'use strict';
/**
 * Runs the REAL Daemon Crypto Worker code (daemon/src) in-process, but talking to the MockLedger instead of Fabric.
 * Hashing, diffing, chunking and scheduling are the production code paths; only the Fabric transport is simulated.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const DAEMON_SRC = path.resolve(__dirname, '../../daemon/src');

class LedgerBackedFabricClient {
  constructor(ledger) {
    this.ledger = ledger;
  }
  getDirectory(dirId) { return this.ledger.evaluate('scanner', 'getDirectory', [dirId]); }
  async discoverDirectories() { return this.ledger.evaluate('admin', 'listDirectories'); }
  async getFullActiveBaseline(dirId) {
    const header = await this.ledger.evaluate('scanner', 'getActiveBaseline', [dirId]);
    const entries = [];
    for (let i = 0; i < header.chunkCount; i++) entries.push(...(await this.ledger.evaluate('scanner', 'getBaselineChunk', [dirId, header.version, i])).entries);
    return { header, entries };
  }
  submitScanResult(scanId, dirId, header) { return this.ledger.submit('scanner', 'submitScanResult', [scanId, dirId, JSON.stringify(header)]); }
  putScanFindingsChunk(scanId, n, findings) { return this.ledger.submit('scanner', 'putScanFindingsChunk', [scanId, n, JSON.stringify(findings)]); }
  finalizeScan(scanId) { return this.ledger.submit('scanner', 'finalizeScan', [scanId]); }
  beginBaseline(dirId, chunkSize = 200) { return this.ledger.submit('admin', 'beginBaseline', [dirId, chunkSize]); }
  putBaselineChunk(dirId, version, n, entries) { return this.ledger.submit('admin', 'putBaselineChunk', [dirId, version, n, JSON.stringify(entries)]); }
  submitBaseline(dirId, version, count, ft, mt) { return this.ledger.submit('admin', 'submitBaseline', [dirId, version, count, ft, mt]); }
  async subscribeChaincodeEvents(onEvent) { return this.ledger.onEvent((e) => onEvent(e)); }
  async checkHealth() { return this.ledger.health(); }
  close() {}
}

async function startMockDaemon({ ledger, port = 4100, host = '127.0.0.1', scheduler = true, logger = { info() {}, warn: console.warn } } = {}) {
  const { DaemonStore } = require(path.join(DAEMON_SRC, 'store'));
  const { ScannerService } = require(path.join(DAEMON_SRC, 'scanner-service'));
  const { CronScheduler } = require(path.join(DAEMON_SRC, 'scheduler'));
  const { createHttpServer } = require(path.join(DAEMON_SRC, 'http-server'));

  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mock-daemon-'));
  const config = { chunkSize: 200, scanConcurrency: 8, pathPrefixMap: [], watchDirIds: [], probeMaxMisses: 2, syncIntervalMs: 60000, cronTimezone: undefined };
  const fabric = new LedgerBackedFabricClient(ledger);
  const store = new DaemonStore(stateDir);
  let sched = null;
  const service = new ScannerService({ config, fabric, store, logger, onDirectoriesUpdated: (dirs) => sched && sched.reconcile(dirs) });
  sched = new CronScheduler({ service });
  await service.syncDirectories();
  await service.startEventListener();
  const server = createHttpServer({ service, scheduler: sched, store, fabric });
  await new Promise((r) => server.listen(port, host, r));
  const actualPort = server.address().port;
  return {
    port: actualPort, service, store, scheduler: sched, server,
    async close() {
      sched.stopAll();
      service.stopEventListener();
      await new Promise((r) => { server.close(r); server.closeAllConnections?.(); });
      fs.rmSync(stateDir, { recursive: true, force: true });
    }
  };
}

module.exports = { startMockDaemon, LedgerBackedFabricClient };
