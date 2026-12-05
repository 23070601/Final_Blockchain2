'use strict';
/**
 * Lưu trữ trạng thái cục bộ cho Daemon (cache baseline, danh sách thư mục, lịch sử quét và hàng đợi sync khi Fabric gián đoạn).
 * Ghi nguyên tử (temp file + rename) để tránh hỏng file JSON nếu tiến trình dừng đột ngột.
 */

const fs = require('fs');
const path = require('path');

class DaemonStore {
  constructor(stateDir, maxScans = 200) {
    this.stateDir = stateDir;
    this.maxScans = maxScans;
    this.stateFile = path.join(stateDir, 'daemon-state.json');
    this.baselinesDir = path.join(stateDir, 'baselines');
    this.data = {
      directories: {},
      scans: [],
      pendingSync: [],
      lastSyncAt: null
    };
    this._load();
  }

  _load() {
    fs.mkdirSync(this.stateDir, { recursive: true });
    fs.mkdirSync(this.baselinesDir, { recursive: true });
    if (!fs.existsSync(this.stateFile)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        this.data.directories = parsed.directories || {};
        this.data.scans = Array.isArray(parsed.scans) ? parsed.scans : [];
        this.data.pendingSync = Array.isArray(parsed.pendingSync) ? parsed.pendingSync : [];
        this.data.lastSyncAt = parsed.lastSyncAt || null;
      }
    } catch {
      // Nếu file cũ bị lỗi định dạng thì khởi tạo lại sạch sẽ
    }
  }

  _saveAtomic(filePath, obj) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  }

  _persist() {
    this._saveAtomic(this.stateFile, this.data);
  }

  upsertDirectory(dir) {
    if (!dir || !dir.dirId) return;
    this.data.directories[dir.dirId] = dir;
    this._persist();
  }

  setDirectories(dirs) {
    const next = {};
    for (const d of dirs) {
      if (d && d.dirId) next[d.dirId] = d;
    }
    this.data.directories = next;
    this.data.lastSyncAt = new Date().toISOString();
    this._persist();
  }

  getDirectory(dirId) {
    return this.data.directories[dirId] || null;
  }

  listDirectories() {
    return Object.values(this.data.directories).sort((a, b) => a.dirId.localeCompare(b.dirId));
  }

  _baselineCachePath(dirId, version) {
    return path.join(this.baselinesDir, `${dirId}-v${version}.json`);
  }

  getBaselineCache(dirId, version, expectedFtHash = null) {
    const file = this._baselineCachePath(dirId, version);
    if (!fs.existsSync(file)) return null;
    try {
      const cached = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!cached || !cached.header || !Array.isArray(cached.entries)) return null;
      if (expectedFtHash && cached.header.ftHash !== expectedFtHash) return null;
      return cached;
    } catch {
      return null;
    }
  }

  saveBaselineCache(dirId, version, header, entries) {
    this._saveAtomic(this._baselineCachePath(dirId, version), { header, entries });
  }

  recordScan(scanRecord) {
    const idx = this.data.scans.findIndex((s) => s.scanId && s.scanId === scanRecord.scanId);
    if (idx >= 0) {
      this.data.scans[idx] = scanRecord;
    } else {
      this.data.scans.unshift(scanRecord);
      if (this.data.scans.length > this.maxScans) {
        this.data.scans.length = this.maxScans;
      }
    }
    this._persist();
  }

  listScans(limit = 50, dirId = null) {
    let list = this.data.scans;
    if (dirId) list = list.filter((s) => s.dirId === dirId);
    return list.slice(0, limit);
  }

  getScan(scanId) {
    return this.data.scans.find((s) => s.scanId === scanId) || null;
  }

  enqueuePendingSync(payload) {
    if (this.data.pendingSync.some((p) => p.scanId === payload.scanId)) return;
    this.data.pendingSync.push(payload);
    this._persist();
  }

  getPendingSync() {
    return [...this.data.pendingSync];
  }

  removePendingSync(scanId) {
    const before = this.data.pendingSync.length;
    this.data.pendingSync = this.data.pendingSync.filter((p) => p.scanId !== scanId);
    if (this.data.pendingSync.length !== before) this._persist();
  }

  markSyncAttempt() {
    this.data.lastSyncAt = new Date().toISOString();
    this._persist();
  }
}

module.exports = { DaemonStore };

