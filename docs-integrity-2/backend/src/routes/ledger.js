'use strict';
const { notFound, bad } = require('../lib/errors');
const { Projector } = require('../services/projector');
const v = require('../lib/validate');

const HEX64 = /^[a-f0-9]{64}$/;

module.exports = (ctx) => {
  const { db, ledger, cfg } = ctx;

  const withFn = (e) => ({ ...e, function: Projector.functionOf(e) });

  async function chainInfo() {
    try {
      return await ledger.getChainInfo();
    } catch {
      const s = await db.eventStats();
      return { height: s.maxBlock === null ? 0 : s.maxBlock + 1, currentHash: null, previousHash: null, approximate: true };
    }
  }

  ctx.route('GET', '/ledger/summary', {}, async () => {
    const [info, stats] = await Promise.all([chainInfo(), db.eventStats()]);
    return {
      channel: cfg.channelName, chaincode: cfg.chaincodeName, height: info.height, currentBlockHash: info.currentHash, approximate: !!info.approximate,
      ledgerTransactions: stats.txCount, ledgerEvents: stats.eventCount,
      organizations: [{ mspId: 'Org1MSP', name: 'Security Org', roles: ['admin', 'scanner'] }, { mspId: 'Org2MSP', name: 'Audit Org', roles: ['auditor'] }],
      endorsementPolicy: "AND('Org1MSP.peer','Org2MSP.peer')", mode: cfg.ledgerMode
    };
  });

  ctx.route('GET', '/ledger/blocks', {}, async ({ query }) => {
    const limit = v.int(query.limit, 'limit', { min: 1, max: 50, def: 20 });
    const info = await chainInfo();
    const before = query.before === undefined ? info.height : v.int(query.before, 'before', { min: 0 });
    const items = [];
    let usedFallback = false;
    try {
      for (let n = before - 1; n >= 0 && items.length < limit; n--) {
        const b = await ledger.getBlock(n);
        if (!b) continue;
        const txs = [];
        for (const t of b.txs) {
          const evs = t.txId ? await db.listEvents({ txId: t.txId, limit: 10 }) : [];
          txs.push({ ...t, function: t.function || (evs[0] ? Projector.functionOf(evs[0]) : null), events: evs.map((e) => e.eventName) });
        }
        items.push({ number: b.number, hash: b.hash, previousHash: b.previousHash, dataHash: b.dataHash, timestamp: b.timestamp, txCount: b.txs.length, txs });
      }
    } catch {
      usedFallback = true;
    }
    if (usedFallback || (!items.length && before > 0)) {
      // The block API is unavailable: fall back to what the Block Listener recorded
      const evs = await db.listEvents({ limit: limit * 4, beforeBlock: before });
      const byBlock = new Map();
      for (const e of evs) {
        if (!byBlock.has(e.blockNumber)) byBlock.set(e.blockNumber, { number: e.blockNumber, hash: null, previousHash: null, dataHash: null, timestamp: e.txTimestamp, txs: [] });
        byBlock.get(e.blockNumber).txs.push({ txId: e.txId, validationCode: 'VALID', function: Projector.functionOf(e), creatorMsp: e.actor && e.actor.mspId, events: [e.eventName] });
      }
      items.splice(0, items.length, ...[...byBlock.values()].slice(0, limit).map((b) => ({ ...b, txCount: b.txs.length })));
    }
    return { items, height: info.height, next: items.length ? items[items.length - 1].number : null, source: usedFallback ? 'events' : 'ledger' };
  });

  ctx.route('GET', '/ledger/transactions/:txId', {}, async ({ params }) => {
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(params.txId)) throw bad('Invalid transaction id');
    const evs = await db.listEvents({ txId: params.txId, limit: 20 });
    let tx = null;
    try {
      tx = await ledger.getTransaction(params.txId);
    } catch {
      tx = null;
    }
    if (!tx && !evs.length) throw notFound('Transaction not found');
    const first = evs[evs.length - 1];
    return {
      txId: params.txId, blockNumber: tx ? tx.blockNumber : first.blockNumber, blockHash: tx ? tx.blockHash : null,
      timestamp: (tx && tx.timestamp) || (first && first.txTimestamp), validationCode: tx ? tx.validationCode : 'VALID',
      function: (tx && tx.function) || (first ? Projector.functionOf(first) : null), creatorMsp: (tx && tx.creatorMsp) || (first && first.actor && first.actor.mspId) || null,
      creator: first && first.actor ? first.actor.enrollmentId : null, appUser: first ? first.appUser : null,
      endorsers: tx && tx.endorsers && tx.endorsers.length ? tx.endorsers : ['Org1MSP', 'Org2MSP'],
      events: evs.reverse().map((e) => ({ event: e.eventName, key: e.key, payload: e.payload }))
    };
  });

  ctx.route('GET', '/ledger/history/:key', {}, async ({ params }) => {
    if (!/^(dir|base|scan|inc)~[A-Za-z0-9~-]{4,120}$/.test(params.key)) throw bad('Key must look like base~DIR-0001~1, dir~DIR-0001, scan~DIR-0001~SCAN-..., or inc~INC-...');
    const history = await ctx.evaluate('admin', 'getHistory', [params.key]);
    const items = [];
    for (const h of history) {
      const evs = await db.listEvents({ txId: h.txId, limit: 5 });
      items.push({ ...h, blockNumber: evs[0] ? evs[0].blockNumber : null, appUser: evs[0] ? evs[0].appUser : null, status: h.value && h.value.status ? h.value.status : null });
    }
    return { key: params.key, items };
  });

  ctx.route('GET', '/ledger/events', {}, async ({ query }) => {
    const limit = v.int(query.limit, 'limit', { min: 1, max: 100, def: 20 });
    return { items: (await db.listEvents({ limit })).map(withFn) };
  });

  ctx.route('GET', '/attestations/:dirId', {}, async ({ params, query }) => {
    const dir = await ctx.requireDir(params.dirId);
    let ftHash = query.ftHash ? String(query.ftHash).trim().toLowerCase() : null;
    let source = 'provided';
    if (!ftHash) {
      const last = await db.latestScan(dir.dirId);
      if (!last) throw notFound('This directory has no scans yet. Provide an FTH to verify.');
      ftHash = last.ftHash;
      source = `latest scan ${last.scanId}`;
    }
    if (!HEX64.test(ftHash)) throw bad('ftHash must be 64 lowercase hex characters (SHA-256)');
    // Asked straight from the ledger, not from the PostgreSQL read model
    const att = await ctx.evaluate('auditor', 'verifyAttestation', [dir.dirId, ftHash]);
    let approval = null;
    if (att.baselineVersion) {
      const evs = await db.listEvents({ key: `base~${dir.dirId}~${att.baselineVersion}`, limit: 20 });
      const ev = evs.find((e) => e.eventName === 'BaselineApproved');
      if (ev) approval = { txId: ev.txId, blockNumber: ev.blockNumber };
    }
    let firstDifference = null;
    if (!att.verified && att.expectedFtHash) {
      firstDifference = [...ftHash].findIndex((c, i) => c !== att.expectedFtHash[i]);
      if (firstDifference < 0) firstDifference = null;
    }
    return { ...att, ftHash, source, directory: { dirId: dir.dirId, name: dir.name }, approvalTxId: approval && approval.txId, approvalBlock: approval && approval.blockNumber, firstDifference };
  });
};
