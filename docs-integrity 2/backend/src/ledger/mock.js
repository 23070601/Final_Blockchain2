'use strict';
/**
 * MockLedger: chạy CHÍNH chaincode thật (chaincode/docsapp/lib/docsapp.js) trong bộ nhớ.
 * - Có ví danh tính giả lập (Org1MSP admin/scanner, Org2MSP auditor) nên phân quyền, Quy tắc hai người,
 *   kiểm tra schema và tính lại FTH/MTH đều được thực thi y hệt trên mạng thật.
 * - Mô phỏng giao dịch nguyên tử (lỗi giữa chừng thì hủy mọi ghi), mỗi giao dịch = một khối có chuỗi băm.
 * Dùng cho: chạy demo không cần Docker, kiểm thử tích hợp tự động.
 */
const crypto = require('crypto');
const path = require('path');
const { EventEmitter } = require('events');

const IDENTITIES = {
  admin: { mspId: 'Org1MSP', enrollmentId: 'admin-hang', role: 'admin' },
  scanner: { mspId: 'Org1MSP', enrollmentId: 'scanner', role: 'scanner' },
  auditor: { mspId: 'Org2MSP', enrollmentId: 'auditor-lan', role: 'auditor' }
};
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const SEP = '\u0000';

function makeIterator(items) {
  let i = 0;
  return {
    async next() {
      if (i >= items.length) return { value: undefined, done: true };
      return { value: items[i++], done: false };
    },
    async close() {}
  };
}

class MockLedger {
  constructor({ contract, chaincodeName = 'docsapp', channelName = 'docschannel', identities = IDENTITIES, startBlock = 3 } = {}) {
    if (!contract) {
      const Contract = require(path.resolve(__dirname, '../../../chaincode/docsapp/lib/docsapp'));
      contract = new Contract();
    }
    this.contract = contract;
    this.chaincodeName = chaincodeName;
    this.channelName = channelName;
    this.identities = identities;
    this.state = new Map();
    this.history = new Map();
    this.blocks = [];
    this.events = [];
    this.emitter = new EventEmitter();
    this.emitter.setMaxListeners(50);
    this.available = true;
    this._queue = Promise.resolve();
    this._nextBlock = startBlock;
    this._prevHash = sha('genesis:' + channelName);
    this._lastTs = 0;
  }

  /** Giả lập mất kết nối Fabric (kiểm thử khả năng chịu lỗi). */
  setAvailable(v) {
    this.available = v;
  }

  _checkAvailable() {
    if (!this.available) {
      const e = new Error('FABRIC_UNAVAILABLE: Peer unreachable (mock)');
      e.code = 'FABRIC_UNAVAILABLE';
      throw e;
    }
  }

  _ctx(role, txId, tsSeconds) {
    const id = this.identities[role];
    if (!id) throw new Error(`Unknown identity: ${role}`);
    const self = this;
    const pending = new Map();
    const pendingHistory = [];
    const events = [];
    const read = (key) => (pending.has(key) ? pending.get(key) : self.state.get(key));
    const allEntries = () => {
      const m = new Map(self.state);
      for (const [k, v] of pending) m.set(k, v);
      return m;
    };
    const txTimestamp = { seconds: tsSeconds, nanos: 0 };
    const stub = {
      createCompositeKey: (t, attrs = []) => SEP + [t, ...attrs].join(SEP) + SEP,
      getTxTimestamp: () => txTimestamp,
      getTxID: () => txId,
      async getState(key) {
        const v = read(key);
        return v ? Buffer.from(v) : Buffer.alloc(0);
      },
      async putState(key, buf) {
        const copy = Buffer.from(buf);
        pending.set(key, copy);
        pendingHistory.push({ key, txId, timestamp: txTimestamp, isDelete: false, value: copy });
      },
      async getStateByPartialCompositeKey(objectType, attrs = []) {
        const prefix = SEP + [objectType, ...attrs].join(SEP) + SEP;
        const out = [];
        for (const [k, v] of allEntries()) if (k.startsWith(prefix)) out.push({ key: k, value: Buffer.from(v) });
        out.sort((a, b) => (a.key < b.key ? -1 : 1));
        return makeIterator(out);
      },
      async getQueryResult(q) {
        const { selector } = JSON.parse(q);
        const out = [];
        for (const [k, v] of allEntries()) {
          let doc;
          try {
            doc = JSON.parse(v.toString('utf8'));
          } catch {
            continue;
          }
          if (doc && typeof doc === 'object' && Object.entries(selector).every(([sk, sv]) => doc[sk] === sv)) out.push({ key: k, value: Buffer.from(v) });
        }
        return makeIterator(out);
      },
      async getHistoryForKey(key) {
        const recs = (self.history.get(key) || []).map((r) => ({ ...r, value: Buffer.from(r.value) }));
        return makeIterator(recs);
      },
      setEvent(name, payload) {
        events.push({ name, payload: Buffer.from(payload) });
      }
    };
    const clientIdentity = {
      getMSPID: () => id.mspId,
      getID: () => `x509::CN=${id.enrollmentId}::OU=client`,
      getAttributeValue: (a) => (a === 'role' ? id.role : a === 'hf.EnrollmentID' ? id.enrollmentId : null),
      assertAttributeValue: (a, v) => (a === 'role' ? id.role === v : false)
    };
    return { ctx: { stub, clientIdentity }, pending, pendingHistory, events, id };
  }

  _serialize(fn) {
    const run = this._queue.then(fn, fn);
    this._queue = run.catch(() => {});
    return run;
  }

  /** Gửi giao dịch ghi (chạy chaincode, nếu thành công mới "commit" thành khối mới). */
  async submit(role, fn, args = []) {
    return this._serialize(async () => {
      this._checkAvailable();
      if (typeof this.contract[fn] !== 'function' || fn.startsWith('_')) throw Object.assign(new Error(`Chaincode function does not exist: ${fn}`), { code: 'INVALID_ARGUMENT' });
      const txId = crypto.randomBytes(32).toString('hex');
      let sec = Math.floor(Date.now() / 1000);
      if (sec <= this._lastTs) sec = this._lastTs + 1; // thời gian khối luôn tăng
      this._lastTs = sec;
      const c = this._ctx(role, txId, sec);
      const raw = await this.contract[fn](c.ctx, ...args.map(String));
      // Commit
      for (const [k, v] of c.pending) this.state.set(k, v);
      for (const h of c.pendingHistory) {
        if (!this.history.has(h.key)) this.history.set(h.key, []);
        this.history.get(h.key).push({ txId: h.txId, timestamp: h.timestamp, isDelete: false, value: h.value });
      }
      const number = this._nextBlock++;
      const dataHash = sha(JSON.stringify({ txId, fn, args, sec }));
      const block = {
        number, dataHash, previousHash: this._prevHash, timestamp: new Date(sec * 1000).toISOString(),
        txs: [{ txId, validationCode: 'VALID', function: fn, creatorMsp: c.id.mspId, creator: c.id.enrollmentId, endorsers: ['Org1MSP', 'Org2MSP'], timestamp: new Date(sec * 1000).toISOString() }]
      };
      this._prevHash = sha(block.previousHash + dataHash + number);
      block.hash = this._prevHash;
      this.blocks.push(block);
      const out = { txId, blockNumber: number, result: raw ? JSON.parse(raw) : null };
      for (const ev of c.events) {
        const evt = { eventName: ev.name, blockNumber: number, transactionId: txId, payload: JSON.parse(ev.payload.toString('utf8')) };
        this.events.push(evt);
        setImmediate(() => this.emitter.emit('event', evt));
      }
      return out;
    });
  }

  /** Truy vấn chỉ đọc (không tạo khối, mọi ghi bị hủy). */
  async evaluate(role, fn, args = []) {
    return this._serialize(async () => {
      this._checkAvailable();
      if (typeof this.contract[fn] !== 'function' || fn.startsWith('_')) throw Object.assign(new Error(`Chaincode function does not exist: ${fn}`), { code: 'INVALID_ARGUMENT' });
      const c = this._ctx(role, 'eval-' + crypto.randomBytes(4).toString('hex'), Math.floor(Date.now() / 1000));
      const raw = await this.contract[fn](c.ctx, ...args.map(String));
      return raw ? JSON.parse(raw) : null;
    });
  }

  onEvent(handler) {
    this.emitter.on('event', handler);
    return () => this.emitter.off('event', handler);
  }

  async replayEvents(handler) {
    for (const e of [...this.events]) await handler(e);
  }

  async getChainInfo() {
    const last = this.blocks[this.blocks.length - 1];
    return { height: this._nextBlock, currentHash: last ? last.hash : this._prevHash, previousHash: last ? last.previousHash : null };
  }

  async getBlock(n) {
    return this.blocks.find((b) => b.number === n) || null;
  }

  async getTransaction(txId) {
    for (const b of this.blocks) {
      const t = b.txs.find((x) => x.txId === txId);
      if (t) return { ...t, blockNumber: b.number, blockHash: b.hash };
    }
    return null;
  }

  async health() {
    return { ok: this.available, status: this.available ? 'UP' : 'DOWN', mode: 'mock' };
  }

  async close() {
    this.emitter.removeAllListeners();
  }
}

module.exports = { MockLedger, IDENTITIES };
