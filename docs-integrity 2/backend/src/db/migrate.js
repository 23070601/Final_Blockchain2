'use strict';
/** Run: npm run migrate (creates tables if missing; safe to re-run). */
const { loadConfig } = require('../config');
const { createConnector } = require('./connectors');
const { SqlDb } = require('./sql-db');

if (require.main === module) {
  (async () => {
    const cfg = loadConfig();
    const db = new SqlDb(createConnector(cfg));
    await db.init();
    console.log(`[migrate] Created/verified 7 tables (${db.c.dialect}).`);
    await db.close();
  })().catch((e) => {
    console.error('[migrate] Error:', e.message);
    process.exit(1);
  });
}
