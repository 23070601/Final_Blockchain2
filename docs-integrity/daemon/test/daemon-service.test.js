'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { DaemonStore } = require('../src/store');
const { ScannerService } = require('../src/scanner-service');
const { CronScheduler } = require('../src/scheduler');
const { createRequestHandler } = require('../src/http-server');
const { EventEmitter } = require('node:events');
const { computeRoots } = require('../src/crypto-worker');
const { buildBaseline200 } = require('../../tools/generate-w13-dataset');

class MockFabricClient {
  constructor() {
    this.dirs = new Map();
    this.baselines = new Map(); // `${dirId}~${ver}` -> { header, entries }
    this.scans = new Map();
    this.findings = new Map();
    this.incidents = new Map();
    this.unavailable = false;
    this.txSeq = 0;
  }

  _nextTx() {
    this.txSeq += 1;
    return { txId: `tx-mock-${this.txSeq}`, blockNumber: 10 + this.txSeq };
  }

  _checkAvail() {
    if (this.unavailable) {
      const err = new Error('FABRIC_UNAVAILABLE: Peer unreachable');
      err.code = 'FABRIC_UNAVAILABLE';
      err.retryable = true;
      throw err;
    }
  }

  async getDirectory(dirId) {
    this._checkAvail();
    const d = this.dirs.get(dirId);
    if (!d) {
      const e = new Error(`NOT_FOUND: ${dirId}`);
      e.code = 'NOT_FOUND';
      throw e;
    }
    return d;
  }

  async discoverDirectories() {
    this._checkAvail();
    return [...this.dirs.values()].sort((a, b) => a.dirId.localeCompare(b.dirId));
  }

  async getFullActiveBaseline(dirId) {
    this._checkAvail();
    const dir = await this.getDirectory(dirId);
    const b = this.baselines.get(`${dirId}~${dir.activeBaselineVersion}`);
    if (!b) {
      const e = new Error(`NOT_FOUND: active baseline ${dirId}`);
      e.code = 'NOT_FOUND';
      throw e;
    }
    return b;
  }

  async beginBaseline(dirId, chunkSize) {
    this._checkAvail();
    const dir = await this.getDirectory(dirId);
    const version = dir.latestBaselineVersion + 1;
    dir.latestBaselineVersion = version;
    const header = { docType: 'baseline', dirId, version, status: 'DRAFT', chunkSize };
    this.baselines.set(`${dirId}~${version}`, { header, entries: [] });
    return { ...this._nextTx(), result: header };
  }

  async putBaselineChunk(dirId, version, chunkNo, entries) {
    this._checkAvail();
    const b = this.baselines.get(`${dirId}~${version}`);
    b.entries.push(...entries);
    return { ...this._nextTx(), result: { docType: 'baselineChunk', dirId, version, chunkNo, entries } };
  }

  async submitBaseline(dirId, version, fileCount, ftHash, mtHash) {
    this._checkAvail();
    const b = this.baselines.get(`${dirId}~${version}`);
    const computed = computeRoots(b.entries);
    assert.equal(computed.ftHash, ftHash);
    assert.equal(computed.mtHash, mtHash);
    b.header = { ...b.header, status: 'PROPOSED', fileCount, ftHash, mtHash };
    return { ...this._nextTx(), result: b.header };
  }

  approveMockBaseline(dirId, version) {
    const dir = this.dirs.get(dirId);
    const b = this.baselines.get(`${dirId}~${version}`);
    b.header.status = 'APPROVED';
    dir.activeBaselineVersion = version;
  }

  async submitScanResult(scanId, dirId, header) {
    this._checkAvail();
    if (this.scans.has(scanId)) {
      const e = new Error(`ALREADY_EXISTS: ${scanId}`);
      e.code = 'ALREADY_EXISTS';
      throw e;
    }
    const rec = { docType: 'scanResult', ...header, incidentId: null };
    this.scans.set(scanId, rec);
    return { ...this._nextTx(), result: rec };
  }

  async putScanFindingsChunk(scanId, chunkNo, findings) {
    this._checkAvail();
    if (!this.findings.has(scanId)) this.findings.set(scanId, []);
    this.findings.get(scanId).push(...findings);
    return { ...this._nextTx(), result: { docType: 'scanFindings', scanId, chunkNo, findings } };
  }

  async finalizeScan(scanId) {
    this._checkAvail();
    const scan = this.scans.get(scanId);
    if (scan.verdict === 'TAMPERED') {
      const incId = `INC-${scanId}`;
      scan.incidentId = incId;
      this.incidents.set(incId, { incidentId: incId, scanId, status: 'OPEN' });
    }
    return { ...this._nextTx(), result: scan };
  }

  async checkHealth() {
    return this.unavailable ? { ok: false, status: 'DOWN' } : { ok: true, status: 'UP' };
  }

  async subscribeChaincodeEvents() {
    return () => {};
  }
}

function makeEnv() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'w31-svc-'));
  const dataDir = path.join(tmp, 'accounting');
  const stateDir = path.join(tmp, 'state');
  buildBaseline200(dataDir);
  const config = {
    chunkSize: 50,
    scanConcurrency: 4,
    stateDir,
    watchDirIds: ['DIR-0001'],
    probeMaxMisses: 2,
    pathPrefixMap: [],
    syncIntervalMs: 60000
  };
  return { tmp, dataDir, stateDir, config };
}

test('Luồng đầy đủ: captureAndProposeBaseline (chunking) -> approve -> CLEAN -> TAMPERED -> HTTP API', async () => {
  const { tmp, dataDir, stateDir, config } = makeEnv();
  const fabric = new MockFabricClient();
  fabric.dirs.set('DIR-0001', {
    docType: 'directory',
    dirId: 'DIR-0001',
    name: 'Hồ sơ W1.3',
    path: dataDir,
    scanCron: '*/5 * * * *',
    enabled: true,
    excludePatterns: [],
    activeBaselineVersion: null,
    latestBaselineVersion: 0
  });

  const store = new DaemonStore(stateDir);
  let scheduler = null;
  const silentLog = { info() {}, warn() {}, error() {} };
  const service = new ScannerService({
    config,
    fabric,
    store,
    logger: silentLog,
    onDirectoriesUpdated: (dirs) => scheduler && scheduler.reconcile(dirs)
  });
  scheduler = new CronScheduler({ service, logger: silentLog });

  try {
    // 1. Capture baseline 200 tệp với chunkSize=50 => 4 chunks
    const proposed = await service.captureAndProposeBaseline('DIR-0001', { chunkSize: 50 });
    assert.equal(proposed.fileCount, 200);
    assert.equal(proposed.baseline.status, 'PROPOSED');

    // Chưa approve thì runScan báo NO_ACTIVE_BASELINE
    const noBase = await service.runScan('DIR-0001', 'manual');
    assert.equal(noBase.status, 'NO_ACTIVE_BASELINE');

    // 2. Auditor duyệt baseline -> syncDirectories kích hoạt cron job
    fabric.approveMockBaseline('DIR-0001', 1);
    await service.syncDirectories();
    assert.equal(scheduler.listJobs().length, 1);

    // 3. Quét CLEAN
    const cleanRes = await service.runScan('DIR-0001', 'manual');
    assert.equal(cleanRes.verdict, 'CLEAN');
    assert.equal(cleanRes.fabricStatus, 'COMMITTED');
    assert.equal(cleanRes.filesScanned, 200);
    assert.equal(cleanRes.incidentId, null);

    // 4. Giả lập sửa tệp -> quét TAMPERED + tự mở Incident
    const target = path.join(dataDir, 'set-01/01-invoices/HD001.csv');
    fs.appendFileSync(target, '\nEXTRA_LINE');
    const tamperedRes = await service.runScan('DIR-0001', 'cron');
    assert.equal(tamperedRes.verdict, 'TAMPERED');
    assert.equal(tamperedRes.fabricStatus, 'COMMITTED');
    assert.equal(tamperedRes.summary.modified, 1);
    assert.ok(tamperedRes.incidentId.startsWith('INC-SCAN-DIR-0001-'));

    // 5. Kiểm tra HTTP Control Handler (/health, /status, /scans)
    const handler = createRequestHandler({ service, scheduler, store, fabric });
    const invokeHttp = async (method, url, body = null) => {
      const req = new EventEmitter();
      req.method = method;
      req.url = url;
      let statusCode = 200;
      let rawBody = '';
      const res = {
        writeHead(code) { statusCode = code; },
        end(chunk) { rawBody += chunk ? chunk.toString('utf8') : ''; }
      };
      const done = handler(req, res);
      if (body !== null) req.emit('data', Buffer.from(JSON.stringify(body)));
      req.emit('end');
      await done;
      return { statusCode, data: JSON.parse(rawBody) };
    };

    const hRes = await invokeHttp('GET', '/health');
    assert.equal(hRes.statusCode, 200);
    assert.equal(hRes.data.status, 'UP');
    assert.equal(hRes.data.activeJobs, 1);

    const sRes = await invokeHttp('GET', '/scans');
    assert.equal(sRes.statusCode, 200);
    assert.equal(sRes.data.length, 2);

    const trigRes = await invokeHttp('POST', '/scans/DIR-0001/trigger');
    assert.equal(trigRes.statusCode, 200);
    assert.equal(trigRes.data.verdict, 'TAMPERED');
  } finally {
    scheduler.stopAll();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('TC-15 & TC-06: Mất kết nối Fabric đưa vào pendingSync rồi tự đồng bộ lại; lỗi đọc tệp không gửi sai lên Fabric', async (t) => {
  const { tmp, dataDir, stateDir, config } = makeEnv();
  const fabric = new MockFabricClient();
  fabric.dirs.set('DIR-0001', {
    docType: 'directory',
    dirId: 'DIR-0001',
    name: 'Hồ sơ W1.3',
    path: dataDir,
    scanCron: '*/5 * * * *',
    enabled: true,
    excludePatterns: [],
    activeBaselineVersion: null,
    latestBaselineVersion: 0
  });

  const store = new DaemonStore(stateDir);
  const silentLog = { info() {}, warn() {}, error() {} };
  const service = new ScannerService({ config, fabric, store, logger: silentLog });

  try {
    await service.captureAndProposeBaseline('DIR-0001');
    fabric.approveMockBaseline('DIR-0001', 1);
    await service.syncDirectories();

    // Tắt Fabric giả lập mất kết nối (TC-15)
    fabric.unavailable = true;
    const offlineRes = await service.runScan('DIR-0001', 'manual');
    assert.equal(offlineRes.verdict, 'CLEAN');
    assert.equal(offlineRes.fabricStatus, 'VERIFICATION_UNAVAILABLE');
    assert.equal(store.getPendingSync().length, 1);

    // Khôi phục Fabric -> syncPendingScans đồng bộ thành công
    fabric.unavailable = false;
    const syncRes = await service.syncPendingScans();
    assert.equal(syncRes.synced.length, 1);
    assert.equal(store.getPendingSync().length, 0);
    assert.equal(store.getScan(offlineRes.scanId).fabricStatus, 'COMMITTED');

    // TC-06: Khóa quyền đọc 1 tệp -> INCOMPLETE, không ghi lên Fabric
    if (!(typeof process.geteuid === 'function' && process.geteuid() === 0)) {
      const locked = path.join(dataDir, 'set-01/03-ledgers/cash-ledger.csv');
      fs.chmodSync(locked, 0o000);
      const beforeCount = fabric.scans.size;
      const incRes = await service.runScan('DIR-0001', 'manual');
      fs.chmodSync(locked, 0o644);
      assert.equal(incRes.verdict, 'INCOMPLETE');
      assert.equal(incRes.fabricStatus, 'SKIPPED_INCOMPLETE');
      assert.equal(incRes.readErrors.length, 1);
      assert.equal(fabric.scans.size, beforeCount);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
