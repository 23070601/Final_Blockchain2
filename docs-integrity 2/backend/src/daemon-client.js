'use strict';
const { AppError } = require('./lib/errors');

const MESSAGES = {
  NOT_FOUND: 'The daemon could not find that directory on the ledger',
  NO_ACTIVE_BASELINE: 'This directory has no approved baseline yet. Propose a baseline and have an auditor approve it first',
  SKIPPED_IN_PROGRESS: 'A scan of this directory is already running',
  READ_ERROR: 'Baseline capture was aborted because some files could not be read',
  FABRIC_UNAVAILABLE: 'The Fabric network is currently unreachable',
  FORBIDDEN_ROLE: 'Rejected by the chaincode: identity role not allowed',
  INVALID_STATE: 'Rejected by the chaincode: invalid state for this action',
  ALREADY_EXISTS: 'Rejected by the chaincode: item already exists',
  HASH_MISMATCH: 'Rejected by the chaincode: hash mismatch'
};

/** HTTP client for the Daemon Crypto Worker control API (W3.1). */
class DaemonClient {
  constructor(baseUrl, { fetchImpl = globalThis.fetch, timeoutMs = 10 * 60 * 1000 } = {}) {
    this.baseUrl = baseUrl;
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  async _call(method, path, body) {
    let res;
    try {
      res = await this.fetch(this.baseUrl + path, {
        method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(this.timeoutMs)
      });
    } catch (err) {
      throw new AppError(503, 'DAEMON_UNAVAILABLE', `The scanner daemon is unreachable at ${this.baseUrl}`, { rawMessage: err.message });
    }
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) {
      const code = (data && (data.code || data.status)) || 'DAEMON_ERROR';
      throw new AppError(res.status === 404 ? 404 : res.status === 409 ? 409 : res.status === 503 ? 503 : 502, code, MESSAGES[code] || `Daemon error: ${code}`, { rawMessage: data && data.message });
    }
    return data;
  }

  async proposeBaseline(dirId, chunkSize) {
    return this._call('POST', `/baselines/${dirId}/propose`, chunkSize ? { chunkSize } : {});
  }

  async runScan(dirId) {
    const r = await this._call('POST', `/scans/${dirId}/trigger`, {});
    if (r && ['ERROR', 'FABRIC_UNAVAILABLE'].includes(r.status)) throw new AppError(r.status === 'FABRIC_UNAVAILABLE' ? 503 : 502, r.status, MESSAGES[r.status] || 'The scan failed', { rawMessage: r.error });
    return r;
  }

  async health() {
    try {
      return await this._call('GET', '/health');
    } catch (err) {
      return { status: 'DOWN', daemon: 'DOWN', error: err.message };
    }
  }

  async status() {
    return this._call('GET', '/status');
  }

  async sync() {
    return this._call('POST', '/sync', {});
  }
}

module.exports = { DaemonClient };
