'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadConfig } = require('../src/config');
const { SqlDb } = require('../src/db/sql-db');
const { createConnector } = require('../src/db/connectors');
const { MockLedger } = require('../src/ledger/mock');
const { tagErrors } = require('../src/ledger');
const { DaemonClient } = require('../src/daemon-client');
const { buildServer } = require('../src/server');
const { seedUsers } = require('../src/services/seed');
const { startMockDaemon } = require('../dev/mock-daemon');

const T0 = 1700000000;

/** Boot the full stack in-process: SQLite DB, real chaincode on a mock ledger, real daemon code, real API. */
async function bootStack({ allowedRoots = [] } = {}) {
  const cfg = loadConfig({
    jwtSecret: 'test-secret-test-secret-test-secret-123', dbDriver: 'sqlite', sqliteFile: ':memory:', ledgerMode: 'mock', port: 0, host: '127.0.0.1',
    corsOrigins: ['http://localhost:5173'], sseHeartbeatMs: 60000, allowedRoots, telegram: { token: '', chatId: '' }, smtp: { host: '', port: 587, user: '', pass: '', from: '', to: '' }
  });
  const db = new SqlDb(createConnector(cfg));
  await db.init();
  await seedUsers(db, cfg.seed, { info() {} });
  const ledger = tagErrors(new MockLedger());
  const daemonSrv = await startMockDaemon({ ledger, port: 0 });
  const daemon = new DaemonClient(`http://127.0.0.1:${daemonSrv.port}`);
  const app = buildServer({ cfg, db, ledger, daemon, log: { info() {}, warn() {}, error() {} } });
  const addr = await app.listen(0, '127.0.0.1');
  app.projector.start();
  const base = `http://127.0.0.1:${addr.port}/api`;

  async function call(method, url, { token, body, raw } = {}) {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (raw) return res;
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data };
  }
  const login = async (u, p) => (await call('POST', '/auth/login', { body: { username: u, password: p } })).data;
  const admin = await login(cfg.seed.adminUsername, cfg.seed.adminPassword);
  const auditor = await login(cfg.seed.auditorUsername, cfg.seed.auditorPassword);

  /** Wait for a job to finish. */
  async function waitJob(jobId, tok) {
    for (let i = 0; i < 200; i++) {
      const { data } = await call('GET', `/jobs/${jobId}`, { token: tok });
      if (data.status !== 'RUNNING') return data;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error('job timeout');
  }
  const eventually = async (fn, ms = 3000) => {
    const end = Date.now() + ms;
    let last;
    while (Date.now() < end) { last = await fn(); if (last) return last; await new Promise((r) => setTimeout(r, 25)); }
    return last;
  };

  /** Make a fresh docs directory on disk with deterministic content and mtimes. */
  function makeDocs() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-'));
    const put = (rel, content, t = T0) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content); fs.utimesSync(f, t, t); return f; };
    put('ledger/2026-q1.csv', 'id,amount\n1,100\n2,250\n');
    put('ledger/2026-q2.csv', 'id,amount\n3,75\n');
    put('invoices/INV-001.txt', 'Invoice 001: 1200 USD\n');
    put('readme.txt', 'Sample accounting records\n');
    return { root, put, rm: (rel) => fs.unlinkSync(path.join(root, rel)), touch: (rel, t) => fs.utimesSync(path.join(root, rel), t, t) };
  }

  async function close() {
    await app.close();
    await daemonSrv.close();
    await db.close();
  }
  return { cfg, db, ledger, app, call, admin, auditor, waitJob, eventually, makeDocs, close, base, T0, daemonSrv };
}

module.exports = { bootStack, T0 };
