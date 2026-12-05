'use strict';
/**
 * Kết nối Hyperledger Fabric Gateway (@hyperledger/fabric-gateway + @grpc/grpc-js).
 * - Mặc định dùng danh tính 'scanner' (Org1MSP) cho luồng quét và ghi kết quả.
 * - Hỗ trợ kết nối phụ bằng danh tính 'admin' (Org1MSP) khi kích hoạt capture-baseline.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const grpc = require('@grpc/grpc-js');
const { connect, signers } = require('@hyperledger/fabric-gateway');

const CHAINCODE_ERROR_PREFIXES = [
  'FORBIDDEN_ROLE',
  'FORBIDDEN_SAME_ORG',
  'NOT_FOUND',
  'ALREADY_EXISTS',
  'INVALID_STATE',
  'INVALID_ARGUMENT',
  'HASH_MISMATCH',
  'CHUNK_INCOMPLETE'
];

function firstFileInDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    throw new Error(`MSP directory missing: ${dirPath}`);
  }
  const files = fs.readdirSync(dirPath).filter((f) => !f.startsWith('.')).sort();
  if (files.length === 0) {
    throw new Error(`No files found in ${dirPath}`);
  }
  return path.join(dirPath, files[0]);
}

function loadIdentityFromMspDir(mspDir, mspId) {
  const certPath = firstFileInDir(path.join(mspDir, 'signcerts'));
  const keyPath = firstFileInDir(path.join(mspDir, 'keystore'));
  const credentials = fs.readFileSync(certPath);
  const privateKeyPem = fs.readFileSync(keyPath, 'utf8');
  const privateKey = crypto.createPrivateKey(privateKeyPem);
  return {
    mspId,
    credentials,
    signer: signers.newPrivateKeySigner(privateKey)
  };
}

function normalizeFabricError(err) {
  if (!err) return new Error('Unknown Fabric error');
  const detailMsgs = Array.isArray(err.details)
    ? err.details.map((d) => (d && d.message ? d.message : String(d))).filter(Boolean)
    : [];
  const combined = [err.message || '', ...detailMsgs].join(' | ');

  for (const prefix of CHAINCODE_ERROR_PREFIXES) {
    if (combined.includes(`${prefix}:`)) {
      const m = combined.match(new RegExp(`${prefix}:[^|]*`));
      const clean = new Error(m ? m[0].trim() : combined);
      clean.code = prefix;
      clean.retryable = false;
      clean.cause = err;
      return clean;
    }
  }

  const grpcCode = err.code !== undefined ? err.code : err.cause && err.cause.code;
  const unavailable =
    grpcCode === grpc.status.UNAVAILABLE ||
    grpcCode === grpc.status.DEADLINE_EXCEEDED ||
    grpcCode === 14 ||
    grpcCode === 4 ||
    /UNAVAILABLE|DEADLINE_EXCEEDED|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|channel closed|connect/i.test(combined);

  if (unavailable) {
    const netErr = new Error(`FABRIC_UNAVAILABLE: ${combined}`);
    netErr.code = 'FABRIC_UNAVAILABLE';
    netErr.retryable = true;
    netErr.cause = err;
    return netErr;
  }

  return err instanceof Error ? err : new Error(combined);
}

class FabricGatewayHandle {
  constructor({ endpoint, hostAlias, tlsCertPath, mspDir, mspId, channelName, chaincodeName }) {
    this.endpoint = endpoint;
    this.hostAlias = hostAlias;
    this.tlsCertPath = tlsCertPath;
    this.mspDir = mspDir;
    this.mspId = mspId;
    this.channelName = channelName;
    this.chaincodeName = chaincodeName;
    this.client = null;
    this.gateway = null;
    this.network = null;
    this.contract = null;
  }

  connect() {
    if (this.contract) return this;
    if (!this.tlsCertPath || !fs.existsSync(this.tlsCertPath)) {
      const err = new Error(
        `FABRIC_UNAVAILABLE: Không tìm thấy chứng chỉ TLS peer tại '${this.tlsCertPath || '(empty)'}'. Đặt PEER_TLS_CERT_PATH hoặc FABRIC_SAMPLES.`
      );
      err.code = 'FABRIC_UNAVAILABLE';
      err.retryable = true;
      throw err;
    }
    const tlsRootCert = fs.readFileSync(this.tlsCertPath);
    const tlsCredentials = grpc.credentials.createSsl(tlsRootCert);
    this.client = new grpc.Client(this.endpoint, tlsCredentials, {
      'grpc.ssl_target_name_override': this.hostAlias,
      'grpc.default_authority': this.hostAlias
    });

    const id = loadIdentityFromMspDir(this.mspDir, this.mspId);
    this.gateway = connect({
      client: this.client,
      identity: { mspId: id.mspId, credentials: id.credentials },
      signer: id.signer,
      evaluateOptions: () => ({ deadline: Date.now() + 15000 }),
      endorseOptions: () => ({ deadline: Date.now() + 30000 }),
      submitOptions: () => ({ deadline: Date.now() + 30000 }),
      commitStatusOptions: () => ({ deadline: Date.now() + 60000 })
    });
    this.network = this.gateway.getNetwork(this.channelName);
    this.contract = this.network.getContract(this.chaincodeName);
    return this;
  }

  close() {
    if (this.gateway) {
      try {
        this.gateway.close();
      } catch {
        // ignore
      }
      this.gateway = null;
      this.network = null;
      this.contract = null;
    }
    if (this.client) {
      try {
        this.client.close();
      } catch {
        // ignore
      }
      this.client = null;
    }
  }

  async evaluateJson(fn, ...args) {
    this.connect();
    try {
      const bytes = await this.contract.evaluateTransaction(fn, ...args);
      const raw = Buffer.from(bytes).toString('utf8');
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      throw normalizeFabricError(err);
    }
  }

  async submitJson(fn, ...args) {
    this.connect();
    try {
      const submitted = await this.contract.submitAsync(fn, { arguments: args });
      const status = await submitted.getStatus();
      if (!status.successful) {
        throw new Error(`Commit thất bại với mã ${status.code} cho ${fn}`);
      }
      const raw = Buffer.from(submitted.getResult()).toString('utf8');
      return {
        txId: submitted.getTransactionId(),
        blockNumber: status.blockNumber !== undefined ? Number(status.blockNumber) : null,
        result: raw ? JSON.parse(raw) : null
      };
    } catch (err) {
      throw normalizeFabricError(err);
    }
  }
}

class DocsFabricClient {
  constructor(config) {
    this.config = config;
    this.scannerHandle = new FabricGatewayHandle({
      endpoint: config.peerEndpoint,
      hostAlias: config.peerHostAlias,
      tlsCertPath: config.peerTlsCertPath,
      mspDir: config.scannerMspDir,
      mspId: config.mspId,
      channelName: config.channelName,
      chaincodeName: config.chaincodeName
    });
    this.adminHandle = null;
  }

  _getAdminHandle() {
    if (!this.adminHandle) {
      this.adminHandle = new FabricGatewayHandle({
        endpoint: this.config.peerEndpoint,
        hostAlias: this.config.peerHostAlias,
        tlsCertPath: this.config.peerTlsCertPath,
        mspDir: this.config.adminMspDir,
        mspId: this.config.mspId,
        channelName: this.config.channelName,
        chaincodeName: this.config.chaincodeName
      });
    }
    return this.adminHandle;
  }

  connect() {
    this.scannerHandle.connect();
    return this;
  }

  close() {
    this.scannerHandle.close();
    if (this.adminHandle) {
      this.adminHandle.close();
      this.adminHandle = null;
    }
  }

  // ==================== SCANNER OPERATIONS ====================

  getDirectory(dirId) {
    return this.scannerHandle.evaluateJson('getDirectory', dirId);
  }

  getActiveBaseline(dirId) {
    return this.scannerHandle.evaluateJson('getActiveBaseline', dirId);
  }

  getBaseline(dirId, version) {
    return this.scannerHandle.evaluateJson('getBaseline', dirId, String(version));
  }

  getBaselineChunk(dirId, version, chunkNo) {
    return this.scannerHandle.evaluateJson('getBaselineChunk', dirId, String(version), String(chunkNo));
  }

  async getFullActiveBaseline(dirId) {
    const header = await this.getActiveBaseline(dirId);
    const entries = [];
    for (let i = 0; i < header.chunkCount; i++) {
      const ch = await this.getBaselineChunk(dirId, header.version, i);
      if (ch && Array.isArray(ch.entries)) entries.push(...ch.entries);
    }
    return { header, entries };
  }

  submitScanResult(scanId, dirId, header) {
    return this.scannerHandle.submitJson('submitScanResult', scanId, dirId, JSON.stringify(header));
  }

  putScanFindingsChunk(scanId, chunkNo, findings) {
    return this.scannerHandle.submitJson('putScanFindingsChunk', scanId, String(chunkNo), JSON.stringify(findings));
  }

  finalizeScan(scanId) {
    return this.scannerHandle.submitJson('finalizeScan', scanId);
  }

  /**
   * Dò các thư mục đã đăng ký bằng quyền scanner (getDirectory tuần tự DIR-0001.. + WATCH_DIR_IDS)
   * vì chaincode listDirectories chỉ mở cho admin/auditor.
   */
  async discoverDirectories(knownIds = [], maxMisses = 3) {
    const dirsById = new Map();
    const checked = new Set();

    const tryGet = async (dirId) => {
      checked.add(dirId);
      try {
        const d = await this.getDirectory(dirId);
        if (d && d.dirId) dirsById.set(d.dirId, d);
        return true;
      } catch (err) {
        if (err.code === 'NOT_FOUND') return false;
        throw err;
      }
    };

    for (const id of knownIds) {
      if (!checked.has(id)) await tryGet(id);
    }

    let misses = 0;
    for (let seq = 1; misses < maxMisses; seq++) {
      const dirId = `DIR-${String(seq).padStart(4, '0')}`;
      if (checked.has(dirId)) {
        if (dirsById.has(dirId)) misses = 0;
        else misses += 1;
        continue;
      }
      const found = await tryGet(dirId);
      if (found) misses = 0;
      else misses += 1;
    }

    return [...dirsById.values()].sort((a, b) => a.dirId.localeCompare(b.dirId));
  }

  async checkHealth() {
    try {
      await this.getDirectory('DIR-0001');
      return { ok: true, status: 'UP' };
    } catch (err) {
      if (err.code === 'NOT_FOUND') {
        return { ok: true, status: 'UP' };
      }
      return { ok: false, status: 'DOWN', error: err.message };
    }
  }

  async subscribeChaincodeEvents(onEvent, onError) {
    this.scannerHandle.connect();
    const events = await this.scannerHandle.network.getChaincodeEvents(this.config.chaincodeName);
    let stopped = false;

    (async () => {
      try {
        for await (const event of events) {
          if (stopped) break;
          let payload = null;
          try {
            const raw = Buffer.from(event.payload).toString('utf8');
            payload = raw ? JSON.parse(raw) : null;
          } catch {
            payload = null;
          }
          await onEvent({
            eventName: event.eventName,
            blockNumber: Number(event.blockNumber),
            transactionId: event.transactionId,
            payload
          });
        }
      } catch (err) {
        if (!stopped && onError) onError(normalizeFabricError(err));
      }
    })();

    return () => {
      stopped = true;
      try {
        events.close();
      } catch {
        // ignore
      }
    };
  }

  // ==================== ADMIN OPERATIONS (CAPTURE BASELINE) ====================

  createDirectory(name, dirPath, scanCron, excludePatterns = []) {
    return this._getAdminHandle().submitJson(
      'createDirectory',
      name,
      dirPath,
      scanCron,
      JSON.stringify(excludePatterns)
    );
  }

  beginBaseline(dirId, chunkSize = 200) {
    return this._getAdminHandle().submitJson('beginBaseline', dirId, String(chunkSize));
  }

  putBaselineChunk(dirId, version, chunkNo, entries) {
    return this._getAdminHandle().submitJson(
      'putBaselineChunk',
      dirId,
      String(version),
      String(chunkNo),
      JSON.stringify(entries)
    );
  }

  submitBaseline(dirId, version, fileCount, ftHash, mtHash) {
    return this._getAdminHandle().submitJson(
      'submitBaseline',
      dirId,
      String(version),
      String(fileCount),
      ftHash,
      mtHash
    );
  }
}

module.exports = {
  DocsFabricClient,
  FabricGatewayHandle,
  loadIdentityFromMspDir,
  normalizeFabricError
};

