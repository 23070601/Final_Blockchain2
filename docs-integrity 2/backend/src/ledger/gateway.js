'use strict';
/**
 * Kết nối Hyperledger Fabric thật bằng @hyperledger/fabric-gateway.
 * Ba danh tính lấy từ ví đã cấp ở W2.1: admin-hang (Org1), scanner (Org1), auditor-lan (Org2).
 * Backend chỉ ký bằng danh tính ứng với vai trò của người dùng; chaincode tự kiểm tra lại quyền.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { decodeBlock, decodeChainInfo } = require('./block-decoder');

const CC_ERRORS = ['FORBIDDEN_ROLE', 'FORBIDDEN_SAME_ORG', 'NOT_FOUND', 'ALREADY_EXISTS', 'INVALID_STATE', 'INVALID_ARGUMENT', 'HASH_MISMATCH', 'CHUNK_INCOMPLETE'];

function firstFile(dir) {
  if (!fs.existsSync(dir)) throw new Error(`MSP directory missing: ${dir}`);
  const files = fs.readdirSync(dir).filter((f) => !f.startsWith('.')).sort();
  if (!files.length) throw new Error(`Directory is empty: ${dir}`);
  return path.join(dir, files[0]);
}

function normalizeError(err, grpc) {
  const details = Array.isArray(err && err.details) ? err.details.map((d) => (d && d.message) || String(d)) : [];
  const combined = [(err && err.message) || '', ...details].join(' | ');
  for (const p of CC_ERRORS) {
    if (combined.includes(`${p}:`)) {
      const m = combined.match(new RegExp(`${p}:[^|]*`));
      const e = new Error(m ? m[0].trim() : combined);
      e.code = p;
      return e;
    }
  }
  const gcode = err && (err.code !== undefined ? err.code : err.cause && err.cause.code);
  if (gcode === grpc.status.UNAVAILABLE || gcode === grpc.status.DEADLINE_EXCEEDED || /UNAVAILABLE|DEADLINE_EXCEEDED|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|channel closed/i.test(combined)) {
    const e = new Error(`FABRIC_UNAVAILABLE: ${combined}`);
    e.code = 'FABRIC_UNAVAILABLE';
    return e;
  }
  return err instanceof Error ? err : new Error(combined);
}

function findPeerTls(cfg, orgKey) {
  const explicit = cfg.peers[orgKey].tlsCertPath;
  if (explicit) return path.resolve(cfg.root || process.cwd(), explicit);
  const n = orgKey === 'org1' ? 1 : 2;
  const rel = path.join('peerOrganizations', `org${n}.example.com`, 'peers', `peer0.org${n}.example.com`, 'tls', 'ca.crt');
  const bases = [cfg.fabricOrganizationsDir, process.env.FABRIC_SAMPLES && path.join(process.env.FABRIC_SAMPLES, 'test-network', 'organizations'),
    path.join(os.homedir(), 'fabric-samples', 'test-network', 'organizations'), path.join(os.homedir(), 'fabric', 'fabric-samples', 'test-network', 'organizations')].filter(Boolean);
  for (const b of bases) if (fs.existsSync(path.join(b, rel))) return path.join(b, rel);
  return '';
}

class GatewayLedger {
  constructor(cfg) {
    this.cfg = cfg;
    this.grpc = require('@grpc/grpc-js');
    this.fg = require('@hyperledger/fabric-gateway');
    this.handles = new Map();
    this.clients = new Map();
    this.stopEvents = null;
  }

  _client(orgKey) {
    if (this.clients.has(orgKey)) return this.clients.get(orgKey);
    const tls = findPeerTls(this.cfg, orgKey);
    if (!tls || !fs.existsSync(tls)) {
      const e = new Error(`FABRIC_UNAVAILABLE: Peer TLS certificate not found for ${orgKey}. Set PEER*_TLS_CERT_PATH or FABRIC_ORGANIZATIONS_DIR.`);
      e.code = 'FABRIC_UNAVAILABLE';
      throw e;
    }
    const p = this.cfg.peers[orgKey];
    const client = new this.grpc.Client(p.endpoint, this.grpc.credentials.createSsl(fs.readFileSync(tls)), {
      'grpc.ssl_target_name_override': p.hostAlias,
      'grpc.default_authority': p.hostAlias
    });
    this.clients.set(orgKey, client);
    return client;
  }

  _handle(role) {
    if (this.handles.has(role)) return this.handles.get(role);
    const idCfg = this.cfg.identities[role];
    if (!idCfg) throw new Error(`No identity for role: ${role}`);
    const orgKey = idCfg.org;
    const mspDir = path.join(this.cfg.walletDir, orgKey, idCfg.name, 'msp');
    const credentials = fs.readFileSync(firstFile(path.join(mspDir, 'signcerts')));
    const privateKey = crypto.createPrivateKey(fs.readFileSync(firstFile(path.join(mspDir, 'keystore')), 'utf8'));
    const gateway = this.fg.connect({
      client: this._client(orgKey),
      identity: { mspId: this.cfg.peers[orgKey].mspId, credentials },
      signer: this.fg.signers.newPrivateKeySigner(privateKey),
      evaluateOptions: () => ({ deadline: Date.now() + 15000 }),
      endorseOptions: () => ({ deadline: Date.now() + 30000 }),
      submitOptions: () => ({ deadline: Date.now() + 30000 }),
      commitStatusOptions: () => ({ deadline: Date.now() + 60000 })
    });
    const network = gateway.getNetwork(this.cfg.channelName);
    const h = { gateway, network, contract: network.getContract(this.cfg.chaincodeName), qscc: network.getContract('qscc') };
    this.handles.set(role, h);
    return h;
  }

  async submit(role, fn, args = []) {
    try {
      const { contract } = this._handle(role);
      const sub = await contract.submitAsync(fn, { arguments: args.map(String) });
      const status = await sub.getStatus();
      if (!status.successful) throw new Error(`Commit failed with code ${status.code} for ${fn}`);
      const raw = Buffer.from(sub.getResult()).toString('utf8');
      return { txId: sub.getTransactionId(), blockNumber: Number(status.blockNumber), result: raw ? JSON.parse(raw) : null };
    } catch (err) {
      throw normalizeError(err, this.grpc);
    }
  }

  async evaluate(role, fn, args = []) {
    try {
      const { contract } = this._handle(role);
      const raw = Buffer.from(await contract.evaluateTransaction(fn, ...args.map(String))).toString('utf8');
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      throw normalizeError(err, this.grpc);
    }
  }

  /** Lắng nghe sự kiện chaincode (Block Listener), tự kết nối lại và không bỏ sót khối nhờ nhớ block cuối. */
  onEvent(handler, { onError } = {}) {
    let stopped = false;
    let lastBlock = null;
    let current = null;
    const loop = async () => {
      while (!stopped) {
        try {
          const { network } = this._handle('auditor');
          const opts = lastBlock === null ? {} : { startBlock: BigInt(lastBlock) };
          current = await network.getChaincodeEvents(this.cfg.chaincodeName, opts);
          for await (const ev of current) {
            let payload = null;
            try { payload = JSON.parse(Buffer.from(ev.payload).toString('utf8')); } catch { payload = null; }
            lastBlock = Number(ev.blockNumber);
            await handler({ eventName: ev.eventName, blockNumber: lastBlock, transactionId: ev.transactionId, payload });
          }
        } catch (err) {
          if (stopped) return;
          if (onError) onError(normalizeError(err, this.grpc));
          this.handles.delete('auditor');
        }
        if (!stopped) await new Promise((r) => setTimeout(r, 3000));
      }
    };
    loop();
    return () => { stopped = true; try { current && current.close(); } catch { /* bỏ qua */ } };
  }

  /** Phát lại toàn bộ sự kiện từ khối 0 đến hiện tại (dừng khi im lặng idleMs). */
  async replayEvents(handler, { idleMs = 2000 } = {}) {
    const { network } = this._handle('auditor');
    const events = await network.getChaincodeEvents(this.cfg.chaincodeName, { startBlock: 0n });
    let timer = null;
    const iter = events[Symbol.asyncIterator]();
    try {
      while (true) {
        const next = await Promise.race([iter.next(), new Promise((r) => { timer = setTimeout(() => r({ done: true, idle: true }), idleMs); })]);
        clearTimeout(timer);
        if (next.done) break;
        const ev = next.value;
        let payload = null;
        try { payload = JSON.parse(Buffer.from(ev.payload).toString('utf8')); } catch { payload = null; }
        await handler({ eventName: ev.eventName, blockNumber: Number(ev.blockNumber), transactionId: ev.transactionId, payload });
      }
    } finally {
      events.close();
    }
  }

  async _qscc(fn, ...args) {
    const { qscc } = this._handle('auditor');
    return qscc.evaluateTransaction(fn, ...args);
  }

  async getChainInfo() {
    try {
      return decodeChainInfo(await this._qscc('GetChainInfo', this.cfg.channelName));
    } catch (err) {
      throw normalizeError(err, this.grpc);
    }
  }

  async getBlock(n) {
    try {
      return decodeBlock(await this._qscc('GetBlockByNumber', this.cfg.channelName, String(n)));
    } catch (err) {
      throw normalizeError(err, this.grpc);
    }
  }

  async getTransaction(txId) {
    try {
      const block = decodeBlock(await this._qscc('GetBlockByTxID', this.cfg.channelName, txId));
      const tx = block.txs.find((t) => t.txId === txId);
      return tx ? { ...tx, blockNumber: block.number, blockHash: block.hash } : null;
    } catch (err) {
      const e = normalizeError(err, this.grpc);
      if (/not found|no such transaction/i.test(String(e.message))) return null;
      throw e;
    }
  }

  async health() {
    try {
      await this.evaluate('auditor', 'listDirectories');
      return { ok: true, status: 'UP', mode: 'gateway' };
    } catch (err) {
      return { ok: false, status: 'DOWN', mode: 'gateway', error: err.message };
    }
  }

  async close() {
    if (this.stopEvents) this.stopEvents();
    for (const h of this.handles.values()) { try { h.gateway.close(); } catch { /* bỏ qua */ } }
    for (const c of this.clients.values()) { try { c.close(); } catch { /* bỏ qua */ } }
    this.handles.clear();
    this.clients.clear();
  }
}

module.exports = { GatewayLedger, normalizeError, findPeerTls };
