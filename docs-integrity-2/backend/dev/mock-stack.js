'use strict';
/**
 * One-command demo without Docker or Fabric:   npm run dev:mock
 * Boots: real chaincode on an in-memory ledger + real Daemon worker + the API (+ the built frontend if present).
 * Sign in with the seeded accounts printed at start-up. Use `node dev/tamper.js <docs-dir> all` to attack the demo folder.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { loadConfig } = require('../src/config');
const { SqlDb } = require('../src/db/sql-db');
const { createConnector } = require('../src/db/connectors');
const { MockLedger } = require('../src/ledger/mock');
const { tagErrors } = require('../src/ledger');
const { DaemonClient } = require('../src/daemon-client');
const { buildServer } = require('../src/server');
const { seedUsers } = require('../src/services/seed');
const { startMockDaemon } = require('./mock-daemon');

const T0 = 1700000000;

function makeDemoDocs(root) {
  const files = {
    'ledger/2026-q1.csv': 'id,account,amount\n1,ACME-001,1200.00\n2,ACME-002,250.00\n3,ACME-003,980.50\n',
    'ledger/2026-q2.csv': 'id,account,amount\n4,ACME-004,75.00\n5,ACME-005,310.25\n',
    'invoices/INV-001.txt': 'Invoice INV-001\nCustomer: Acme Inc\nTotal: 1200 USD\n',
    'invoices/INV-002.txt': 'Invoice INV-002\nCustomer: Apex Corp\nTotal: 250 USD\n',
    'contracts/supply-agreement.txt': 'Supply agreement between Acme Inc and Apex Corp, 2026.\n',
    'readme.txt': 'Accounting records for fiscal year 2026.\n'
  };
  for (const [rel, content] of Object.entries(files)) {
    const f = path.join(root, rel);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, content);
    fs.utimesSync(f, T0, T0);
  }
}

async function main() {
  const demoRoot = path.resolve(__dirname, '../data/demo-docs');
  fs.rmSync(demoRoot, { recursive: true, force: true });
  makeDemoDocs(demoRoot);

  const staticDir = path.resolve(__dirname, '../../frontend/dist');
  const cfg = loadConfig({
    jwtSecret: process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex'), dbDriver: 'sqlite', sqliteFile: ':memory:', ledgerMode: 'mock',
    port: Number(process.env.PORT) || 5000, host: '127.0.0.1', corsOrigins: ['http://localhost:3000', 'http://localhost:5173', 'http://127.0.0.1:5000', 'http://localhost:5000'],
    staticDir: fs.existsSync(staticDir) ? staticDir : ''
  });
  const db = new SqlDb(createConnector(cfg));
  await db.init();
  await seedUsers(db, cfg.seed, console);
  const ledger = tagErrors(new MockLedger());
  const daemonSrv = await startMockDaemon({ ledger, port: 4100, logger: { info() {}, warn: console.warn } });
  const app = buildServer({ cfg, db, ledger, daemon: new DaemonClient('http://127.0.0.1:4100') });
  const addr = await app.listen();
  app.projector.start();

  if (process.argv.includes('--demo') || process.env.DEMO === '1') {
    // Pre-load a realistic story: directory, approved baseline, one clean scan
    const d = await ledger.submit('admin', 'createDirectory', ['Accounting records 2026', demoRoot, '*/1 * * * *', JSON.stringify(['*.tmp'])]);
    await daemonSrv.service.syncDirectories();
    await daemonSrv.service.captureAndProposeBaseline(d.result.dirId, {});
    await ledger.submit('auditor', 'approveBaseline', [d.result.dirId, 1, 'Verified against the paper originals']);
    await daemonSrv.service.runScan(d.result.dirId, 'manual');
    await app.projector.resync();
  }

  console.log('\n  DocGuard Chain — mock stack (no Docker, no Fabric)');
  console.log(`  API + UI : http://127.0.0.1:${addr.port}${cfg.staticDir ? '' : '   (build the frontend to serve the UI here)'}`);
  console.log(`  Admin    : ${cfg.seed.adminUsername} / ${cfg.seed.adminPassword}`);
  console.log(`  Auditor  : ${cfg.seed.auditorUsername} / ${cfg.seed.auditorPassword}`);
  console.log(`  Demo docs: ${demoRoot}`);
  console.log(`  Attack   : node dev/tamper.js ${path.relative(process.cwd(), demoRoot) || demoRoot} all\n`);

  const stop = async () => { await app.close(); await daemonSrv.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((e) => { console.error(e); process.exit(1); });
