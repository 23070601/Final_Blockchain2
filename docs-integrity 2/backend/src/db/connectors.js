'use strict';
const fs = require('fs');
const path = require('path');

/** Kết nối PostgreSQL thật (production / Docker Compose). */
function pgConnector(connectionString) {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString, max: 10 });
  return {
    dialect: 'pg',
    async exec(sql) {
      await pool.query(sql);
    },
    async query(text, params = []) {
      const res = await pool.query(text, params);
      return { rows: res.rows, rowCount: res.rowCount };
    },
    async close() {
      await pool.end();
    }
  };
}

/**
 * Kết nối SQLite (node:sqlite có sẵn trong Node >= 22.13) chỉ dùng cho dev/test không cần PostgreSQL.
 * Cùng một bộ truy vấn SQL chuẩn của adapter được chạy trên cả hai.
 */
function sqliteConnector(file) {
  const { DatabaseSync } = require('node:sqlite');
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON');
  const conv = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
  return {
    dialect: 'sqlite',
    async exec(sql) {
      db.exec(
        sql
          .replace(/BIGSERIAL PRIMARY KEY/g, 'INTEGER PRIMARY KEY AUTOINCREMENT')
          .replace(/\bJSONB\b/g, 'TEXT')
          .replace(/\bTIMESTAMPTZ\b/g, 'TEXT')
          .replace(/\bBOOLEAN\b/g, 'INTEGER')
          .replace(/DEFAULT TRUE/g, 'DEFAULT 1')
          .replace(/DEFAULT FALSE/g, 'DEFAULT 0')
      );
    },
    async query(text, params = []) {
      const sql = text.replace(/\$(\d+)/g, '?$1');
      const stmt = db.prepare(sql);
      if (/^\s*(select|with)\b/i.test(sql) || /\breturning\b/i.test(sql)) {
        return { rows: stmt.all(...params.map(conv)).map((r) => ({ ...r })) };
      }
      const r = stmt.run(...params.map(conv));
      return { rows: [], rowCount: Number(r.changes) };
    },
    async close() {
      db.close();
    }
  };
}

function createConnector(cfg) {
  if (cfg.dbDriver === 'sqlite') return sqliteConnector(cfg.sqliteFile);
  if (!cfg.databaseUrl) throw new Error('DATABASE_URL is required when DB_DRIVER=pg');
  return pgConnector(cfg.databaseUrl);
}

module.exports = { createConnector, pgConnector, sqliteConnector };
