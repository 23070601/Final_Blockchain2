'use strict';
/**
 * Dịch vụ điều phối Daemon Crypto Worker:
 * - Đồng bộ thư mục từ Fabric (bằng quyền scanner + sự kiện chaincode)
 * - Quét đệ quy, đối chiếu FTH/MTH & diffTrees với baseline đang hiệu lực
 * - Chia chunk findings và ghi nhận ScanResult lên Hyperledger Fabric
 * - Xử lý lỗi đọc tệp (INCOMPLETE, không báo nhầm DELETED/CLEAN) và mất kết nối Fabric (hàng đợi sync)
 */

const { resolveLocalPath } = require('./config');
const cryptoWorker = require('./crypto-worker');

function formatUtc14(epochSec) {
  const d = new Date(epochSec * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return (
    String(d.getUTCFullYear()) +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds())
  );
}

class ScannerService {
  constructor({ config, fabric, store, worker = cryptoWorker, logger = console, onDirectoriesUpdated = null }) {
    this.config = config;
    this.fabric = fabric;
    this.store = store;
    this.worker = worker;
    this.logger = logger;
    this.onDirectoriesUpdated = onDirectoriesUpdated;
    this._inFlight = new Set();
    this._lastScanEpochSec = new Map();
    this._unsubscribeEvents = null;
  }

  _nextScanId(dirId) {
    let sec = Math.floor(Date.now() / 1000);
    const prev = this._lastScanEpochSec.get(dirId) || 0;
    if (sec <= prev) sec = prev + 1;
    this._lastScanEpochSec.set(dirId, sec);
    return `SCAN-${dirId}-${formatUtc14(sec)}`;
  }

  async syncDirectories() {
    const knownIds = new Set([
      ...(this.config.watchDirIds || []),
      ...this.store.listDirectories().map((d) => d.dirId)
    ]);

    try {
      const dirs = await this.fabric.discoverDirectories([...knownIds], this.config.probeMaxMisses);
      this.store.setDirectories(dirs);
      if (this.onDirectoriesUpdated) this.onDirectoriesUpdated(dirs);
      return { ok: true, directories: dirs };
    } catch (err) {
      this.store.markSyncAttempt();
      this.logger.warn?.(`[syncDirectories] Không thể đồng bộ từ Fabric (${err.code || err.message}), dùng cache cục bộ.`);
      const cached = this.store.listDirectories();
      if (this.onDirectoriesUpdated) this.onDirectoriesUpdated(cached);
      return { ok: false, error: err.message, directories: cached };
    }
  }

  async startEventListener() {
    if (this._unsubscribeEvents) return;
    try {
      this._unsubscribeEvents = await this.fabric.subscribeChaincodeEvents(
        async (evt) => {
          const name = evt.eventName;
          const dirId = evt.payload && evt.payload.dirId;
          if (!dirId) return;
          if (name === 'DirectoryCreated' || name === 'DirectoryUpdated' || name === 'BaselineApproved') {
            this.logger.info?.(`[event] ${name} cho ${dirId} (block ${evt.blockNumber})`);
            try {
              const dir = await this.fabric.getDirectory(dirId);
              if (dir) {
                this.store.upsertDirectory(dir);
                if (this.onDirectoriesUpdated) this.onDirectoriesUpdated(this.store.listDirectories());
              }
            } catch (err) {
              this.logger.warn?.(`[event] Làm mới ${dirId} thất bại: ${err.message}`);
            }
          }
        },
        (err) => {
          this.logger.warn?.(`[event] Luồng sự kiện chaincode bị ngắt: ${err.message}`);
          this._unsubscribeEvents = null;
        }
      );
    } catch (err) {
      this.logger.warn?.(`[event] Không đăng ký được sự kiện chaincode: ${err.message}`);
    }
  }

  stopEventListener() {
    if (this._unsubscribeEvents) {
      this._unsubscribeEvents();
      this._unsubscribeEvents = null;
    }
  }

  async _resolveDirectory(dirId) {
    try {
      const dir = await this.fabric.getDirectory(dirId);
      if (dir) this.store.upsertDirectory(dir);
      return { dir, fabricAvailable: true };
    } catch (err) {
      if (err.code === 'FABRIC_UNAVAILABLE') {
        const cached = this.store.getDirectory(dirId);
        if (cached) return { dir: cached, fabricAvailable: false };
      }
      throw err;
    }
  }

  async _resolveActiveBaseline(dir) {
    const ver = dir.activeBaselineVersion;
    const cached = this.store.getBaselineCache(dir.dirId, ver);
    if (cached) {
      return cached;
    }
    const fetched = await this.fabric.getFullActiveBaseline(dir.dirId);
    this.store.saveBaselineCache(dir.dirId, fetched.header.version, fetched.header, fetched.entries);
    return fetched;
  }

  async _submitScanPayload(payload) {
    const { scanId, dirId, header, findingChunks } = payload;

    let submitRes = null;
    try {
      submitRes = await this.fabric.submitScanResult(scanId, dirId, header);
    } catch (err) {
      if (err.code !== 'ALREADY_EXISTS') throw err;
    }

    for (let i = 0; i < findingChunks.length; i++) {
      await this.fabric.putScanFindingsChunk(scanId, i, findingChunks[i]);
    }

    try {
      const finalRes = await this.fabric.finalizeScan(scanId);
      return {
        txId: finalRes.txId || (submitRes && submitRes.txId) || null,
        blockNumber: finalRes.blockNumber ?? (submitRes && submitRes.blockNumber) ?? null,
        onChainScan: finalRes.result
      };
    } catch (err) {
      if (err.code === 'INVALID_STATE' && /finalize/i.test(err.message)) {
        return {
          txId: submitRes ? submitRes.txId : null,
          blockNumber: submitRes ? submitRes.blockNumber : null,
          onChainScan: null
        };
      }
      throw err;
    }
  }

  /** Chạy một phiên quét đầy đủ cho dirId và gửi kết quả lên Fabric. */
  async runScan(dirId, trigger = 'manual') {
    if (this._inFlight.has(dirId)) {
      return { status: 'SKIPPED_IN_PROGRESS', dirId, trigger };
    }
    this._inFlight.add(dirId);

    try {
      let dir;
      try {
        const resolved = await this._resolveDirectory(dirId);
        dir = resolved.dir;
      } catch (err) {
        return {
          status: err.code === 'FABRIC_UNAVAILABLE' ? 'FABRIC_UNAVAILABLE' : 'ERROR',
          fabricStatus: err.code === 'FABRIC_UNAVAILABLE' ? 'VERIFICATION_UNAVAILABLE' : 'ERROR',
          dirId,
          trigger,
          error: err.message
        };
      }

      if (!dir) {
        return { status: 'NOT_FOUND', dirId, trigger };
      }
      if (dir.activeBaselineVersion === null || dir.activeBaselineVersion === undefined) {
        return { status: 'NO_ACTIVE_BASELINE', dirId, trigger };
      }

      let baseline;
      try {
        baseline = await this._resolveActiveBaseline(dir);
      } catch (err) {
        return {
          status: err.code === 'FABRIC_UNAVAILABLE' ? 'FABRIC_UNAVAILABLE' : 'ERROR',
          fabricStatus: err.code === 'FABRIC_UNAVAILABLE' ? 'VERIFICATION_UNAVAILABLE' : 'ERROR',
          dirId,
          trigger,
          error: err.message
        };
      }

      const localPath = resolveLocalPath(dir.path, this.config.pathPrefixMap);
      const startedAt = new Date().toISOString();
      const scan = await this.worker.scanDirectory(localPath, {
        excludePatterns: dir.excludePatterns,
        concurrency: this.config.scanConcurrency
      });
      const finishedAt = new Date().toISOString();
      const scanId = this._nextScanId(dirId);

      // TC-06: Lỗi đọc tệp/thư mục -> ghi nhận INCOMPLETE + readErrors, KHÔNG báo nhầm DELETED hoặc CLEAN lên Fabric
      if (scan.readErrors.length > 0) {
        const partialDiff = this.worker.diffTrees(baseline.entries, scan.entries, {
          readErrors: scan.readErrors,
          unreadableDirs: scan.unreadableDirs
        });
        const roots = this.worker.computeRoots(scan.entries);
        const incompleteRecord = {
          scanId,
          dirId,
          trigger,
          baselineVersion: baseline.header.version,
          startedAt,
          finishedAt,
          durationMs: scan.durationMs,
          filesScanned: scan.fileCount,
          totalBytes: scan.totalBytes,
          ftHash: roots.ftHash,
          mtHash: roots.mtHash,
          verdict: 'INCOMPLETE',
          fabricStatus: 'SKIPPED_INCOMPLETE',
          summary: partialDiff.summary,
          unreadableCount: partialDiff.unreadableCount,
          readErrors: scan.readErrors,
          skippedSymlinks: scan.skippedSymlinks,
          findings: partialDiff.findings,
          incidentId: null,
          txId: null
        };
        this.store.recordScan(incompleteRecord);
        this.logger.warn?.(
          `[scan:${dirId}] INCOMPLETE (${scan.readErrors.length} lỗi đọc, không gửi kết quả sai lên Fabric)`
        );
        return incompleteRecord;
      }

      const roots = this.worker.computeRoots(scan.entries);
      const hashesMatch = roots.ftHash === baseline.header.ftHash && roots.mtHash === baseline.header.mtHash;

      let verdict = 'CLEAN';
      let findings = [];
      let summary = {
        unchanged: scan.fileCount,
        modified: 0,
        timestomped: 0,
        added: 0,
        deleted: 0
      };

      if (!hashesMatch) {
        verdict = 'TAMPERED';
        const diff = this.worker.diffTrees(baseline.entries, scan.entries);
        findings = diff.findings;
        summary = diff.summary;
      }

      const findingChunks = this.worker.chunkArray(findings, this.config.chunkSize);
      const header = {
        scanId,
        dirId,
        baselineVersion: baseline.header.version,
        startedAt,
        finishedAt,
        durationMs: scan.durationMs,
        filesScanned: scan.fileCount,
        ftHash: roots.ftHash,
        mtHash: roots.mtHash,
        verdict,
        summary,
        findingsChunkCount: findingChunks.length
      };

      const payload = { scanId, dirId, header, findingChunks };
      const diffTree = verdict === 'TAMPERED' ? this.worker.buildDiffTree(baseline.entries, scan.entries, findings) : null;

      try {
        const committed = await this._submitScanPayload(payload);
        const record = {
          ...header,
          trigger,
          totalBytes: scan.totalBytes,
          skippedSymlinks: scan.skippedSymlinks,
          readErrors: [],
          fabricStatus: 'COMMITTED',
          txId: committed.txId,
          blockNumber: committed.blockNumber,
          incidentId: committed.onChainScan ? committed.onChainScan.incidentId : null,
          findings,
          diffTree
        };
        this.store.recordScan(record);
        this.logger.info?.(
          `[scan:${dirId}] ${scanId} -> ${verdict} (${scan.fileCount} tệp, ${scan.durationMs}ms, tx=${committed.txId})`
        );
        return record;
      } catch (err) {
        if (err.code === 'FABRIC_UNAVAILABLE') {
          this.store.enqueuePendingSync(payload);
          const pendingRecord = {
            ...header,
            trigger,
            totalBytes: scan.totalBytes,
            skippedSymlinks: scan.skippedSymlinks,
            readErrors: [],
            fabricStatus: 'VERIFICATION_UNAVAILABLE',
            error: err.message,
            txId: null,
            blockNumber: null,
            incidentId: null,
            findings,
            diffTree
          };
          this.store.recordScan(pendingRecord);
          this.logger.warn?.(`[scan:${dirId}] ${scanId} Fabric không khả dụng, đã lưu hàng đợi đồng bộ lại.`);
          return pendingRecord;
        }
        throw err;
      }
    } finally {
      this._inFlight.delete(dirId);
    }
  }

  /** Đồng bộ lại các kết quả quét khi Fabric đã phục hồi (TC-15). */
  async syncPendingScans() {
    const pending = this.store.getPendingSync();
    const synced = [];
    const failed = [];

    for (const payload of pending) {
      try {
        const committed = await this._submitScanPayload(payload);
        this.store.removePendingSync(payload.scanId);
        const prev = this.store.getScan(payload.scanId) || payload.header;
        const updated = {
          ...prev,
          fabricStatus: 'COMMITTED',
          error: undefined,
          txId: committed.txId,
          blockNumber: committed.blockNumber,
          incidentId: committed.onChainScan ? committed.onChainScan.incidentId : prev.incidentId || null
        };
        this.store.recordScan(updated);
        synced.push(payload.scanId);
      } catch (err) {
        failed.push({ scanId: payload.scanId, error: err.message });
        if (err.code === 'FABRIC_UNAVAILABLE') break;
      }
    }
    return { total: pending.length, synced, failed };
  }

  /** Chụp baseline từ thư mục cục bộ và gửi đề xuất DRAFT -> PROPOSED lên Fabric bằng danh tính admin. */
  async captureAndProposeBaseline(dirId, options = {}) {
    const dir = await this.fabric.getDirectory(dirId);
    if (!dir) {
      const err = new Error(`NOT_FOUND: Không tìm thấy thư mục '${dirId}'`);
      err.code = 'NOT_FOUND';
      throw err;
    }

    const chunkSize = options.chunkSize || this.config.chunkSize;
    const localPath = options.pathOverride || resolveLocalPath(dir.path, this.config.pathPrefixMap);
    const scan = await this.worker.scanDirectory(localPath, {
      excludePatterns: dir.excludePatterns,
      concurrency: this.config.scanConcurrency
    });

    if (scan.readErrors.length > 0) {
      const err = new Error(
        `READ_ERROR: Không thể chụp baseline do có ${scan.readErrors.length} lỗi đọc (${scan.readErrors[0].path})`
      );
      err.code = 'READ_ERROR';
      err.readErrors = scan.readErrors;
      throw err;
    }

    const roots = this.worker.computeRoots(scan.entries);
    const began = await this.fabric.beginBaseline(dirId, chunkSize);
    const version = began.result.version;
    const chunks = this.worker.chunkArray(scan.entries, chunkSize);

    for (let i = 0; i < chunks.length; i++) {
      await this.fabric.putBaselineChunk(dirId, version, i, chunks[i]);
    }

    const submitted = await this.fabric.submitBaseline(
      dirId,
      version,
      scan.entries.length,
      roots.ftHash,
      roots.mtHash
    );

    this.store.saveBaselineCache(dirId, version, submitted.result, scan.entries);
    return {
      baseline: submitted.result,
      txId: submitted.txId,
      blockNumber: submitted.blockNumber,
      fileCount: scan.entries.length,
      totalBytes: scan.totalBytes,
      durationMs: scan.durationMs
    };
  }
}

module.exports = { ScannerService, formatUtc14 };

