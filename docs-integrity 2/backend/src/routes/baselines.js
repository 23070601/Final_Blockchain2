'use strict';
const { notFound, bad, conflict } = require('../lib/errors');
const { accepted } = require('../app');
const { compareEntries } = require('../lib/diff');
const v = require('../lib/validate');

module.exports = (ctx) => {
  const { db, projector, daemon, jobs } = ctx;
  const entryCache = new Map(); // `${dirId}~${version}` -> entries[] (non-draft baselines are immutable on the ledger)

  /** Read all baseline file entries from the ledger chunk by chunk. */
  async function loadEntries(dirId, version, chunkCount) {
    const key = `${dirId}~${version}`;
    if (entryCache.has(key)) return entryCache.get(key);
    const entries = [];
    for (let i = 0; i < chunkCount; i++) {
      const chunk = await ctx.evaluate('admin', 'getBaselineChunk', [dirId, version, i]);
      entries.push(...chunk.entries);
    }
    if (entryCache.size > 20) entryCache.delete(entryCache.keys().next().value);
    entryCache.set(key, entries);
    return entries;
  }
  ctx.loadBaselineEntries = loadEntries;

  async function requireBaseline(dirId, version) {
    v.dirId(dirId);
    const n = v.version(version);
    const b = await db.getBaseline(dirId, n);
    if (!b) throw notFound(`Baseline ${dirId} v${n} not found`);
    return b;
  }

  ctx.route('GET', '/directories/:dirId/baselines', {}, async ({ params }) => {
    await ctx.requireDir(params.dirId);
    return { items: await db.listBaselines(params.dirId) };
  });

  // Approval queue for the Auditor screen
  ctx.route('GET', '/baselines/pending', {}, async () => {
    const items = await db.listBaselinesByStatus('PROPOSED');
    const out = [];
    for (const b of items) {
      const dir = await db.getDirectory(b.dirId);
      let compare = null;
      if (dir && dir.activeBaselineVersion) {
        const active = await db.getBaseline(b.dirId, dir.activeBaselineVersion);
        if (active) compare = { againstVersion: active.version, ...compareEntries(await loadEntries(b.dirId, active.version, active.chunkCount), await loadEntries(b.dirId, b.version, b.chunkCount)) };
      }
      out.push({ ...b, compare });
    }
    return { items: out };
  });

  ctx.route('POST', '/directories/:dirId/baselines', { roles: ['ADMIN'] }, async ({ params, body, user }) => {
    const dir = await ctx.requireDir(params.dirId);
    const chunkSize = v.int(body.chunkSize, 'chunkSize', { min: 1, max: 1000 });
    const open = (await db.listBaselines(dir.dirId)).find((b) => b.status === 'PROPOSED' || b.status === 'DRAFT');
    if (open) throw conflict(`Baseline v${open.version} is still ${open.status === 'PROPOSED' ? 'waiting for an auditor' : 'being written'}. Wait for the decision before proposing another one.`);
    const job = jobs.start('baseline.propose', { dirId: dir.dirId, requestedBy: user.username }, async (step) => {
      step('Scanning the directory and writing chunks to the ledger');
      const r = await daemon.proposeBaseline(dir.dirId, chunkSize);
      step('Syncing the read model');
      await projector.refreshDirectory(dir.dirId);
      await projector.refreshBaselines(dir.dirId);
      const ver = r.baseline.version;
      if (r.txId) { projector.appUsers.set(r.txId, user.username); await db.setBaselineTx(dir.dirId, ver, r.txId); }
      return { version: ver, fileCount: r.fileCount, totalBytes: r.totalBytes, durationMs: r.durationMs, txId: r.txId, blockNumber: r.blockNumber };
    });
    return accepted({ jobId: job.jobId, status: job.status, dirId: dir.dirId });
  });

  ctx.route('GET', '/directories/:dirId/baselines/:version', {}, async ({ params, query }) => {
    const b = await requireBaseline(params.dirId, params.version);
    const page = v.int(query.page, 'page', { min: 0, def: 0 });
    const pageSize = v.int(query.pageSize, 'pageSize', { min: 1, max: 1000, def: 100 });
    const entries = await loadEntries(b.dirId, b.version, b.chunkCount);
    const dir = await db.getDirectory(b.dirId);
    let compare = null;
    if (dir && dir.activeBaselineVersion && dir.activeBaselineVersion !== b.version) {
      const active = await db.getBaseline(b.dirId, dir.activeBaselineVersion);
      if (active) compare = { againstVersion: active.version, ...compareEntries(await loadEntries(b.dirId, active.version, active.chunkCount), entries) };
    }
    return { ...b, total: entries.length, page, pageSize, entries: entries.slice(page * pageSize, (page + 1) * pageSize), compare };
  });

  async function decide(fn, { params, body, user }) {
    const b = await requireBaseline(params.dirId, params.version);
    if (b.status !== 'PROPOSED') throw conflict(`Baseline v${b.version} is ${b.status}; only a PROPOSED baseline can be decided`);
    const note = body.note === undefined ? '' : v.str(body.note, 'note', { max: 1000, optional: true }) || '';
    if (fn === 'rejectBaseline' && !note) throw bad('A note explaining the rejection is required');
    // The auditor identity signs this transaction. The chaincode independently enforces role and organization.
    const out = await ctx.submit('auditor', user, fn, [b.dirId, b.version, note]);
    await projector.refreshDirectory(b.dirId);
    await projector.refreshBaselines(b.dirId);
    await db.setBaselineTx(b.dirId, b.version, out.txId);
    const fresh = await db.getBaseline(b.dirId, b.version);
    return { ...fresh, txId: out.txId, blockNumber: out.blockNumber };
  }
  ctx.route('POST', '/directories/:dirId/baselines/:version/approve', { roles: ['AUDITOR'] }, (a) => decide('approveBaseline', a));
  ctx.route('POST', '/directories/:dirId/baselines/:version/reject', { roles: ['AUDITOR'] }, (a) => decide('rejectBaseline', a));
};
