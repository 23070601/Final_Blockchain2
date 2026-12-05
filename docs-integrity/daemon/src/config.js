'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

/** Nạp file .env đơn giản nếu tồn tại (không ghi đè biến môi trường đã đặt sẵn). */
function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

/** Tự tìm chứng chỉ TLS root của peer0.org1 trong FABRIC_SAMPLES hoặc thư mục organizations/. */
function resolvePeerTlsCert(daemonRoot, explicitPath) {
  if (explicitPath) return path.resolve(daemonRoot, explicitPath);
  const candidates = [];
  if (process.env.FABRIC_SAMPLES) {
    candidates.push(path.join(process.env.FABRIC_SAMPLES, 'test-network'));
  }
  const home = os.homedir();
  candidates.push(
    path.join(home, 'fabric-samples', 'test-network'),
    path.join(home, 'fabric', 'fabric-samples', 'test-network'),
    path.resolve(daemonRoot, '..')
  );
  for (const base of candidates) {
    const tls = path.join(
      base,
      'organizations',
      'peerOrganizations',
      'org1.example.com',
      'peers',
      'peer0.org1.example.com',
      'tls',
      'ca.crt'
    );
    if (fs.existsSync(tls)) return tls;
  }
  return '';
}

function parsePrefixMap(raw) {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(',')
    .map((pair) => pair.trim())
    .filter(Boolean)
    .map((pair) => {
      const idx = pair.indexOf('=');
      if (idx <= 0) return null;
      return { from: pair.slice(0, idx).trim(), to: pair.slice(idx + 1).trim() };
    })
    .filter(Boolean);
}

function loadConfig(daemonRoot = path.resolve(__dirname, '..')) {
  loadDotEnv(path.join(daemonRoot, '.env'));

  const walletDir = path.resolve(daemonRoot, process.env.WALLET_DIR || '../wallet');
  const scannerMspDir = path.resolve(
    daemonRoot,
    process.env.SCANNER_MSP_DIR || path.join(walletDir, 'org1', 'scanner', 'msp')
  );
  const adminMspDir = path.resolve(
    daemonRoot,
    process.env.ADMIN_MSP_DIR || path.join(walletDir, 'org1', 'admin-hang', 'msp')
  );

  const chunkSizeRaw = Number(process.env.CHUNK_SIZE || 200);
  const chunkSize = Number.isInteger(chunkSizeRaw) && chunkSizeRaw >= 1 && chunkSizeRaw <= 1000 ? chunkSizeRaw : 200;

  const concRaw = Number(process.env.SCAN_CONCURRENCY || 8);
  const scanConcurrency = Number.isInteger(concRaw) && concRaw >= 1 && concRaw <= 64 ? concRaw : 8;

  const httpPortRaw = process.env.HTTP_PORT;
  const httpPort =
    httpPortRaw === 'false' || httpPortRaw === '0'
      ? 0
      : Number.isInteger(Number(httpPortRaw)) && Number(httpPortRaw) > 0
        ? Number(httpPortRaw)
        : 4100;

  return {
    daemonRoot,
    channelName: process.env.CHANNEL_NAME || 'docschannel',
    chaincodeName: process.env.CHAINCODE_NAME || 'docsapp',
    mspId: process.env.ORG1_MSP || 'Org1MSP',
    peerEndpoint: process.env.PEER_ENDPOINT || 'localhost:7051',
    peerHostAlias: process.env.PEER_HOST_ALIAS || 'peer0.org1.example.com',
    peerTlsCertPath: resolvePeerTlsCert(daemonRoot, process.env.PEER_TLS_CERT_PATH),
    walletDir,
    scannerMspDir,
    adminMspDir,
    chunkSize,
    scanConcurrency,
    stateDir: path.resolve(daemonRoot, process.env.STATE_DIR || './data'),
    watchDirIds: (process.env.WATCH_DIR_IDS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    syncIntervalMs: Math.max(5000, Number(process.env.SYNC_INTERVAL_MS || 60000)),
    probeMaxMisses: Math.max(1, Number(process.env.PROBE_MAX_MISSES || 3)),
    pathPrefixMap: parsePrefixMap(process.env.PATH_PREFIX_MAP),
    httpHost: process.env.HTTP_HOST || '127.0.0.1',
    httpPort,
    cronTimezone: process.env.CRON_TIMEZONE || undefined
  };
}

/** Ánh xạ đường dẫn trên chaincode sang đường dẫn cục bộ (nếu cấu hình PATH_PREFIX_MAP). */
function resolveLocalPath(targetPath, prefixMap = []) {
  for (const { from, to } of prefixMap) {
    if (targetPath === from || targetPath.startsWith(from + '/')) {
      return to + targetPath.slice(from.length);
    }
  }
  return targetPath;
}

module.exports = { loadConfig, resolveLocalPath };

