'use strict';
const fs = require('fs');
const path = require('path');

function loadDotEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const eq = t.indexOf('=');
    if (eq <= 0) continue;
    const key = t.slice(0, eq).trim();
    let val = t.slice(eq + 1).trim();
    const hash = val.search(/\s+#/); // bỏ chú thích cuối dòng
    if (hash >= 0 && !/^["']/.test(val)) val = val.slice(0, hash).trim();
    if (/^(["']).*\1$/.test(val)) val = val.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

function int(v, d) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : d;
}

function loadConfig(overrides = {}) {
  const root = path.resolve(__dirname, '..');
  loadDotEnv(path.join(root, '.env'));
  const e = process.env;
  const cfg = {
    root,
    port: int(e.PORT, 5000),
    host: e.HOST || '0.0.0.0',
    corsOrigins: (e.CORS_ORIGINS || 'http://localhost:3000,http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
    jwtSecret: e.JWT_SECRET || '',
    jwtTtl: int(e.JWT_TTL_SECONDS, 3600),
    dbDriver: e.DB_DRIVER || 'pg',
    databaseUrl: e.DATABASE_URL || '',
    sqliteFile: e.SQLITE_FILE || path.join(root, 'data', 'dev.sqlite'),
    ledgerMode: e.LEDGER_MODE || 'gateway',
    channelName: e.CHANNEL_NAME || 'docschannel',
    chaincodeName: e.CHAINCODE_NAME || 'docsapp',
    walletDir: path.resolve(root, e.WALLET_DIR || '../wallet'),
    peers: {
      org1: { endpoint: e.PEER1_ENDPOINT || 'localhost:7051', hostAlias: e.PEER1_HOST_ALIAS || 'peer0.org1.example.com', tlsCertPath: e.PEER1_TLS_CERT_PATH || '', mspId: 'Org1MSP' },
      org2: { endpoint: e.PEER2_ENDPOINT || 'localhost:9051', hostAlias: e.PEER2_HOST_ALIAS || 'peer0.org2.example.com', tlsCertPath: e.PEER2_TLS_CERT_PATH || '', mspId: 'Org2MSP' }
    },
    fabricOrganizationsDir: e.FABRIC_ORGANIZATIONS_DIR || '',
    identities: {
      admin: { org: 'org1', name: e.ADMIN_IDENTITY || 'admin-hang' },
      scanner: { org: 'org1', name: 'scanner' },
      auditor: { org: 'org2', name: e.AUDITOR_IDENTITY || 'auditor-lan' }
    },
    daemonUrl: (e.DAEMON_URL || 'http://127.0.0.1:4100').replace(/\/$/, ''),
    seed: {
      adminUsername: e.SEED_ADMIN_USERNAME || 'hang.nt',
      adminPassword: e.SEED_ADMIN_PASSWORD || 'Admin@2026',
      auditorUsername: e.SEED_AUDITOR_USERNAME || 'lananh.pt',
      auditorPassword: e.SEED_AUDITOR_PASSWORD || 'Auditor@2026'
    },
    telegram: { token: e.TELEGRAM_BOT_TOKEN || '', chatId: e.TELEGRAM_CHAT_ID || '' },
    smtp: { host: e.SMTP_HOST || '', port: int(e.SMTP_PORT, 587), user: e.SMTP_USER || '', pass: e.SMTP_PASS || '', from: e.SMTP_FROM || 'docguard@example.com', to: e.NOTIFY_EMAIL_TO || '' },
    allowedRoots: (e.ALLOWED_ROOTS || '').split(',').map((x) => x.trim()).filter(Boolean),
    staticDir: e.STATIC_DIR ? path.resolve(root, e.STATIC_DIR) : '',
    ...overrides
  };
  return cfg;
}

/** Refuse to start with a weak secret. */
function assertSecure(cfg) {
  if (!cfg.jwtSecret || cfg.jwtSecret.length < 32 || /doi-chuoi-bi-mat/.test(cfg.jwtSecret)) {
    throw new Error('JWT_SECRET must be set, at least 32 characters, and different from the sample value in .env.example');
  }
}

module.exports = { loadConfig, assertSecure };
