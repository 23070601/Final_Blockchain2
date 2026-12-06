'use strict';
/** Production entry point: PostgreSQL + real Fabric network + Daemon over HTTP. */
const { loadConfig, assertSecure } = require('./config');
const { createConnector } = require('./db/connectors');
const { SqlDb } = require('./db/sql-db');
const { createLedger } = require('./ledger');
const { DaemonClient } = require('./daemon-client');
const { buildServer } = require('./server');
const { seedUsers } = require('./services/seed');

async function main() {
  const cfg = loadConfig();
  assertSecure(cfg);
  const db = new SqlDb(createConnector(cfg));
  await db.init();
  await seedUsers(db, cfg.seed);
  const ledger = createLedger(cfg);
  const daemon = new DaemonClient(cfg.daemonUrl);
  const app = buildServer({ cfg, db, ledger, daemon });

  const addr = await app.listen();
  console.log(`[api] Listening on http://${addr.address}:${addr.port} (ledger=${cfg.ledgerMode}, db=${cfg.dbDriver})`);

  app.projector.start();
  // Hydrate the read model from the ledger when the database is empty; keep retrying until the network is reachable
  const hydrate = async () => {
    if ((await db.listDirectories()).length > 0) return;
    try {
      const r = await app.projector.resync();
      console.log(`[api] Read model rebuilt from the ledger: ${JSON.stringify(r)}`);
    } catch (err) {
      console.warn(`[api] Ledger not ready yet (${err.message}); retrying in 10 s`);
      setTimeout(hydrate, 10000).unref();
    }
  };
  hydrate();

  const shutdown = async () => {
    console.log('[api] Shutting down...');
    await app.close();
    await ledger.close();
    await db.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[api] Fatal:', err.message);
    process.exit(1);
  });
}

module.exports = { main };
