'use strict';

const { Contract } = require('fabric-contract-api');
const { mthOf, computeRoots } = require('./hash');

const SHA256_RE = /^[a-f0-9]{64}$/;
const DIR_ID_RE = /^DIR-[0-9]{4}$/;
const SCAN_ID_RE = /^SCAN-DIR-[0-9]{4}-[0-9]{14}$/;
const INC_ID_RE = /^INC-SCAN-DIR-[0-9]{4}-[0-9]{14}$/;
const CRON_RE = /^(\S+\s+){4}\S+$/;

const VALID_MSPS = new Set(['Org1MSP', 'Org2MSP']);
const FINDING_TYPES = new Set(['MODIFIED', 'TIMESTOMPED', 'ADDED', 'DELETED']);
const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const SEVERITY_SET = new Set(SEVERITIES);
const INCIDENT_STATUSES = new Set(['OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'CLOSED']);
const ZERO_HASH = '0'.repeat(64);

function fail(code, message) {
  return new Error(`${code}: ${message}`);
}

function parseJson(raw, label) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw fail('INVALID_ARGUMENT', `${label} phải là chuỗi JSON hợp lệ`);
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw fail('INVALID_ARGUMENT', `${label} JSON không hợp lệ: ${err.message}`);
  }
}

function parseIntStrict(val, label, min = 0, max = Number.MAX_SAFE_INTEGER) {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isInteger(n) || String(val).trim() === '' || n < min || n > max) {
    throw fail('INVALID_ARGUMENT', `${label} phải là số nguyên trong [${min}, ${max}]`);
  }
  return n;
}

function requireNonEmptyStr(val, label, maxLen = 1024) {
  if (typeof val !== 'string' || !val.trim() || val.length > maxLen) {
    throw fail('INVALID_ARGUMENT', `${label} phải là chuỗi 1..${maxLen} ký tự`);
  }
  return val;
}

function requireSha256(val, label) {
  if (typeof val !== 'string' || !SHA256_RE.test(val)) {
    throw fail('INVALID_ARGUMENT', `${label} phải là chuỗi SHA-256 hex thường 64 ký tự`);
  }
  return val;
}

function requireIsoDate(val, label) {
  if (typeof val !== 'string' || Number.isNaN(Date.parse(val))) {
    throw fail('INVALID_ARGUMENT', `${label} phải là thời gian ISO-8601 hợp lệ`);
  }
  return val;
}

function tsToIso(ts) {
  if (!ts) return new Date(0).toISOString();
  let sec = 0;
  if (typeof ts.seconds === 'object' && ts.seconds !== null) {
    sec = typeof ts.seconds.toNumber === 'function' ? ts.seconds.toNumber() : Number(ts.seconds.low || 0);
  } else {
    sec = Number(ts.seconds || 0);
  }
  const ms = sec * 1000 + Math.floor((ts.nanos || 0) / 1e6);
  return new Date(ms).toISOString();
}

function txIsoTime(ctx) {
  return tsToIso(ctx.stub.getTxTimestamp());
}

function extractCn(x509Id) {
  if (typeof x509Id !== 'string') return 'unknown';
  const m = x509Id.match(/CN=([^:/,\n]+)/);
  return m ? m[1] : 'unknown';
}

function getActor(ctx) {
  const mspId = ctx.clientIdentity.getMSPID();
  const role = ctx.clientIdentity.getAttributeValue('role') || '';
  const enrollmentId = ctx.clientIdentity.getAttributeValue('hf.EnrollmentID') || extractCn(ctx.clientIdentity.getID());
  return { mspId, enrollmentId, role };
}

function requireRole(ctx, allowedRoles) {
  const actor = getActor(ctx);
  if (!VALID_MSPS.has(actor.mspId)) {
    throw fail('FORBIDDEN_ROLE', `MSP '${actor.mspId}' không được phép`);
  }
  if (!allowedRoles.includes(actor.role)) {
    throw fail('FORBIDDEN_ROLE', `Yêu cầu role [${allowedRoles.join(', ')}], hiện tại '${actor.role || 'none'}'`);
  }
  return actor;
}

function validateFileEntry(e, idx) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) {
    throw fail('INVALID_ARGUMENT', `entry[${idx}] phải là object`);
  }
  const allowed = ['path', 'sha256', 'size', 'mtimeMs', 'mth'];
  for (const k of Object.keys(e)) {
    if (!allowed.includes(k)) throw fail('INVALID_ARGUMENT', `entry[${idx}] dư trường '${k}'`);
  }
  requireNonEmptyStr(e.path, `entry[${idx}].path`, 1024);
  if (e.path.startsWith('./') || e.path.startsWith('/')) {
    throw fail('INVALID_ARGUMENT', `entry[${idx}].path không được bắt đầu bằng './' hoặc '/'`);
  }
  requireSha256(e.sha256, `entry[${idx}].sha256`);
  requireSha256(e.mth, `entry[${idx}].mth`);
  parseIntStrict(e.size, `entry[${idx}].size`, 0);
  parseIntStrict(e.mtimeMs, `entry[${idx}].mtimeMs`, 0);
  if (e.mth !== mthOf(e.path, e.mtimeMs)) {
    throw fail('HASH_MISMATCH', `entry[${idx}].mth không khớp path/mtimeMs`);
  }
}

function validateFileRef(ref, label) {
  if (ref === null) return;
  if (typeof ref !== 'object' || Array.isArray(ref)) {
    throw fail('INVALID_ARGUMENT', `${label} phải là object hoặc null`);
  }
  for (const k of Object.keys(ref)) {
    if (k !== 'sha256' && k !== 'mtimeMs') throw fail('INVALID_ARGUMENT', `${label} dư trường '${k}'`);
  }
  requireSha256(ref.sha256, `${label}.sha256`);
  parseIntStrict(ref.mtimeMs, `${label}.mtimeMs`, 0);
}

function validateFinding(f, idx) {
  if (!f || typeof f !== 'object' || Array.isArray(f)) {
    throw fail('INVALID_ARGUMENT', `finding[${idx}] phải là object`);
  }
  const req = ['path', 'type', 'severity', 'expected', 'actual', 'mtimeForged', 'mtimeDirection'];
  for (const k of req) {
    if (!(k in f)) throw fail('INVALID_ARGUMENT', `finding[${idx}] thiếu trường '${k}'`);
  }
  for (const k of Object.keys(f)) {
    if (!req.includes(k)) throw fail('INVALID_ARGUMENT', `finding[${idx}] dư trường '${k}'`);
  }
  requireNonEmptyStr(f.path, `finding[${idx}].path`, 1024);
  if (!FINDING_TYPES.has(f.type)) throw fail('INVALID_ARGUMENT', `finding[${idx}].type không hợp lệ`);
  if (!SEVERITY_SET.has(f.severity)) throw fail('INVALID_ARGUMENT', `finding[${idx}].severity không hợp lệ`);
  validateFileRef(f.expected, `finding[${idx}].expected`);
  validateFileRef(f.actual, `finding[${idx}].actual`);
  if (typeof f.mtimeForged !== 'boolean') throw fail('INVALID_ARGUMENT', `finding[${idx}].mtimeForged phải là boolean`);
  if (f.mtimeDirection !== null && f.mtimeDirection !== 'BACKWARD' && f.mtimeDirection !== 'FORWARD') {
    throw fail('INVALID_ARGUMENT', `finding[${idx}].mtimeDirection không hợp lệ`);
  }
}

class DocsAppContract extends Contract {
  constructor() {
    super('DocsAppContract');
  }

  async _readState(ctx, key) {
    const bytes = await ctx.stub.getState(key);
    if (!bytes || bytes.length === 0) return null;
    return JSON.parse(bytes.toString('utf8'));
  }

  async _requireState(ctx, key, msg) {
    const obj = await this._readState(ctx, key);
    if (!obj) throw fail('NOT_FOUND', msg);
    return obj;
  }

  async _writeState(ctx, key, obj) {
    await ctx.stub.putState(key, Buffer.from(JSON.stringify(obj), 'utf8'));
  }

  async _collectIterator(iter) {
    const items = [];
    try {
      while (true) {
        const res = await iter.next();
        if (res.value && res.value.value && res.value.value.length > 0) {
          items.push(JSON.parse(res.value.value.toString('utf8')));
        }
        if (res.done) break;
      }
    } finally {
      await iter.close();
    }
    return items;
  }

  async _iteratePartial(ctx, objectType, attrs = []) {
    const iter = await ctx.stub.getStateByPartialCompositeKey(objectType, attrs);
    return this._collectIterator(iter);
  }

  _emit(ctx, eventName, payload) {
    ctx.stub.setEvent(eventName, Buffer.from(JSON.stringify({ event: eventName, ...payload }), 'utf8'));
  }

  async _findScanResult(ctx, scanId) {
    if (!SCAN_ID_RE.test(scanId)) {
      throw fail('INVALID_ARGUMENT', `scanId '${scanId}' không đúng định dạng`);
    }
    const m = scanId.match(/^SCAN-(DIR-[0-9]{4})-/);
    if (m) {
      const scanKey = ctx.stub.createCompositeKey('scan', [m[1], scanId]);
      const obj = await this._readState(ctx, scanKey);
      if (obj) return { scanKey, scan: obj };
    }
    const all = await this._iteratePartial(ctx, 'scan', []);
    const found = all.find((s) => s.scanId === scanId);
    if (!found) throw fail('NOT_FOUND', `Không tìm thấy kết quả quét '${scanId}'`);
    return { scanKey: ctx.stub.createCompositeKey('scan', [found.dirId, scanId]), scan: found };
  }

  // ==================== 1. THƯ MỤC ====================

  async createDirectory(ctx, name, dirPath, scanCron, excludeJson) {
    const actor = requireRole(ctx, ['admin']);
    requireNonEmptyStr(name, 'name', 100);
    requireNonEmptyStr(dirPath, 'path', 1024);
    if (typeof scanCron !== 'string' || !CRON_RE.test(scanCron.trim())) {
      throw fail('INVALID_ARGUMENT', 'scanCron phải là biểu thức cron 5 trường');
    }
    const rawEx = typeof excludeJson === 'string' ? excludeJson.trim() : '';
    const excludePatterns = rawEx === '' ? [] : parseJson(rawEx, 'excludeJson');
    if (!Array.isArray(excludePatterns) || excludePatterns.some((p) => typeof p !== 'string')) {
      throw fail('INVALID_ARGUMENT', 'excludePatterns phải là mảng chuỗi');
    }

    const existing = await this._iteratePartial(ctx, 'dir', []);
    if (existing.some((d) => d.path === dirPath)) {
      throw fail('ALREADY_EXISTS', `Đường dẫn '${dirPath}' đã được giám sát`);
    }

    const seqKey = ctx.stub.createCompositeKey('seq', ['dir']);
    const seqBytes = await ctx.stub.getState(seqKey);
    const nextSeq = (seqBytes && seqBytes.length > 0 ? parseInt(seqBytes.toString('utf8'), 10) : 0) + 1;
    await ctx.stub.putState(seqKey, Buffer.from(String(nextSeq), 'utf8'));

    const dirId = `DIR-${String(nextSeq).padStart(4, '0')}`;
    const now = txIsoTime(ctx);
    const dir = {
      docType: 'directory',
      dirId,
      name: name.trim(),
      path: dirPath,
      scanCron: scanCron.trim(),
      enabled: true,
      excludePatterns,
      activeBaselineVersion: null,
      latestBaselineVersion: 0,
      createdBy: actor,
      createdAt: now,
      updatedAt: now
    };
    await this._writeState(ctx, ctx.stub.createCompositeKey('dir', [dirId]), dir);
    this._emit(ctx, 'DirectoryCreated', { key: `dir~${dirId}`, txTimestamp: now, actor, dirId });
    return JSON.stringify(dir);
  }

  async updateDirectory(ctx, dirId, patchJson) {
    const actor = requireRole(ctx, ['admin']);
    if (!DIR_ID_RE.test(dirId)) throw fail('INVALID_ARGUMENT', 'dirId không hợp lệ');
    const dirKey = ctx.stub.createCompositeKey('dir', [dirId]);
    const dir = await this._requireState(ctx, dirKey, `Không tìm thấy thư mục '${dirId}'`);
    const patch = parseJson(patchJson, 'patchJson');
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw fail('INVALID_ARGUMENT', 'patchJson phải là object');
    }
    const allowed = new Set(['name', 'scanCron', 'excludePatterns', 'enabled']);
    for (const k of Object.keys(patch)) {
      if (!allowed.has(k)) throw fail('INVALID_ARGUMENT', `Không thể cập nhật trường '${k}'`);
    }
    if ('name' in patch) {
      requireNonEmptyStr(patch.name, 'name', 100);
      dir.name = patch.name.trim();
    }
    if ('scanCron' in patch) {
      if (typeof patch.scanCron !== 'string' || !CRON_RE.test(patch.scanCron.trim())) {
        throw fail('INVALID_ARGUMENT', 'scanCron phải là biểu thức cron 5 trường');
      }
      dir.scanCron = patch.scanCron.trim();
    }
    if ('excludePatterns' in patch) {
      if (!Array.isArray(patch.excludePatterns) || patch.excludePatterns.some((p) => typeof p !== 'string')) {
        throw fail('INVALID_ARGUMENT', 'excludePatterns phải là mảng chuỗi');
      }
      dir.excludePatterns = patch.excludePatterns;
    }
    if ('enabled' in patch) {
      if (typeof patch.enabled !== 'boolean') throw fail('INVALID_ARGUMENT', 'enabled phải là boolean');
      dir.enabled = patch.enabled;
    }
    const now = txIsoTime(ctx);
    dir.updatedAt = now;
    await this._writeState(ctx, dirKey, dir);
    this._emit(ctx, 'DirectoryUpdated', { key: `dir~${dirId}`, txTimestamp: now, actor, dirId });
    return JSON.stringify(dir);
  }

  async getDirectory(ctx, dirId) {
    requireRole(ctx, ['admin', 'auditor', 'scanner']);
    if (!DIR_ID_RE.test(dirId)) throw fail('INVALID_ARGUMENT', 'dirId không hợp lệ');
    const dir = await this._requireState(ctx, ctx.stub.createCompositeKey('dir', [dirId]), `Không tìm thấy thư mục '${dirId}'`);
    return JSON.stringify(dir);
  }

  async listDirectories(ctx) {
    requireRole(ctx, ['admin', 'auditor']);
    const dirs = await this._iteratePartial(ctx, 'dir', []);
    dirs.sort((a, b) => a.dirId.localeCompare(b.dirId));
    return JSON.stringify(dirs);
  }

  // ==================== 2. BASELINE (QUY TẮC HAI NGƯỜI) ====================

  async beginBaseline(ctx, dirId, chunkSize) {
    const actor = requireRole(ctx, ['admin']);
    if (!DIR_ID_RE.test(dirId)) throw fail('INVALID_ARGUMENT', 'dirId không hợp lệ');
    const rawChunk = chunkSize === undefined || chunkSize === null || String(chunkSize).trim() === '' ? 200 : chunkSize;
    const cSize = parseIntStrict(rawChunk, 'chunkSize', 1, 1000);
    const dirKey = ctx.stub.createCompositeKey('dir', [dirId]);
    const dir = await this._requireState(ctx, dirKey, `Không tìm thấy thư mục '${dirId}'`);

    const existing = await this._iteratePartial(ctx, 'base', [dirId]);
    if (existing.some((b) => b.status === 'DRAFT' || b.status === 'PROPOSED')) {
      throw fail('INVALID_STATE', `Thư mục '${dirId}' đang có baseline ở trạng thái DRAFT hoặc PROPOSED`);
    }

    const version = dir.latestBaselineVersion + 1;
    const now = txIsoTime(ctx);
    dir.latestBaselineVersion = version;
    dir.updatedAt = now;
    await this._writeState(ctx, dirKey, dir);

    const baseline = {
      docType: 'baseline',
      dirId,
      version,
      status: 'DRAFT',
      ftHash: ZERO_HASH,
      mtHash: ZERO_HASH,
      fileCount: 0,
      totalBytes: 0,
      chunkSize: cSize,
      chunkCount: 0,
      proposedBy: actor,
      proposedAt: now,
      decidedBy: null,
      decidedAt: null,
      decisionNote: null
    };
    await this._writeState(ctx, ctx.stub.createCompositeKey('base', [dirId, String(version)]), baseline);
    return JSON.stringify(baseline);
  }

  async putBaselineChunk(ctx, dirId, version, chunkNo, entriesJson) {
    requireRole(ctx, ['admin']);
    if (!DIR_ID_RE.test(dirId)) throw fail('INVALID_ARGUMENT', 'dirId không hợp lệ');
    const ver = parseIntStrict(version, 'version', 1);
    const cNo = parseIntStrict(chunkNo, 'chunkNo', 0);

    const baseKey = ctx.stub.createCompositeKey('base', [dirId, String(ver)]);
    const baseline = await this._requireState(ctx, baseKey, `Không tìm thấy baseline '${dirId}~${ver}'`);
    if (baseline.status !== 'DRAFT') {
      throw fail('INVALID_STATE', `Baseline đang ở trạng thái '${baseline.status}', cần 'DRAFT'`);
    }

    const entries = parseJson(entriesJson, 'entriesJson');
    if (!Array.isArray(entries)) throw fail('INVALID_ARGUMENT', 'entriesJson phải là mảng');
    if (entries.length > baseline.chunkSize) {
      throw fail('INVALID_ARGUMENT', `Số mục (${entries.length}) vượt quá chunkSize (${baseline.chunkSize})`);
    }

    const seen = new Set();
    for (let i = 0; i < entries.length; i++) {
      validateFileEntry(entries[i], i);
      if (seen.has(entries[i].path)) {
        throw fail('INVALID_ARGUMENT', `Đường dẫn trùng lặp trong chunk: '${entries[i].path}'`);
      }
      seen.add(entries[i].path);
    }

    const chunk = {
      docType: 'baselineChunk',
      dirId,
      version: ver,
      chunkNo: cNo,
      entries
    };
    await this._writeState(ctx, ctx.stub.createCompositeKey('bchunk', [dirId, String(ver), String(cNo)]), chunk);
    return JSON.stringify(chunk);
  }

  async submitBaseline(ctx, dirId, version, fileCount, ftHash, mtHash) {
    const actor = requireRole(ctx, ['admin']);
    if (!DIR_ID_RE.test(dirId)) throw fail('INVALID_ARGUMENT', 'dirId không hợp lệ');
    const ver = parseIntStrict(version, 'version', 1);
    const expectedCount = parseIntStrict(fileCount, 'fileCount', 0);
    requireSha256(ftHash, 'ftHash');
    requireSha256(mtHash, 'mtHash');

    const baseKey = ctx.stub.createCompositeKey('base', [dirId, String(ver)]);
    const baseline = await this._requireState(ctx, baseKey, `Không tìm thấy baseline '${dirId}~${ver}'`);
    if (baseline.status !== 'DRAFT') {
      throw fail('INVALID_STATE', `Baseline đang ở trạng thái '${baseline.status}', cần 'DRAFT'`);
    }

    const chunks = await this._iteratePartial(ctx, 'bchunk', [dirId, String(ver)]);
    const byNo = new Map();
    for (const ch of chunks) byNo.set(ch.chunkNo, ch);

    const allEntries = [];
    const seenPaths = new Set();
    let totalBytes = 0;

    if (expectedCount === 0 && chunks.length === 0) {
      // Thư mục rỗng hợp lệ
    } else {
      for (let i = 0; i < chunks.length; i++) {
        const ch = byNo.get(i);
        if (!ch) {
          throw fail('CHUNK_INCOMPLETE', `Thiếu chunk số ${i} cho baseline '${dirId}~${ver}'`);
        }
        for (const e of ch.entries) {
          if (seenPaths.has(e.path)) {
            throw fail('INVALID_ARGUMENT', `Đường dẫn trùng lặp giữa các chunk: '${e.path}'`);
          }
          seenPaths.add(e.path);
          totalBytes += e.size;
          allEntries.push(e);
        }
      }
    }

    if (allEntries.length !== expectedCount) {
      throw fail('CHUNK_INCOMPLETE', `Tổng số tệp trong chunk (${allEntries.length}) không khớp fileCount (${expectedCount})`);
    }

    const computed = computeRoots(allEntries);
    if (computed.ftHash !== ftHash || computed.mtHash !== mtHash) {
      throw fail('HASH_MISMATCH', 'Giá trị FTH/MTH tính lại từ chunk không khớp giá trị khai báo');
    }

    const now = txIsoTime(ctx);
    baseline.status = 'PROPOSED';
    baseline.ftHash = ftHash;
    baseline.mtHash = mtHash;
    baseline.fileCount = expectedCount;
    baseline.totalBytes = totalBytes;
    baseline.chunkCount = chunks.length;
    baseline.proposedBy = actor;
    baseline.proposedAt = now;

    await this._writeState(ctx, baseKey, baseline);
    this._emit(ctx, 'BaselineProposed', {
      key: `base~${dirId}~${ver}`,
      txTimestamp: now,
      actor,
      dirId,
      version: ver,
      ftHash,
      mtHash,
      fileCount: expectedCount
    });
    return JSON.stringify(baseline);
  }

  async approveBaseline(ctx, dirId, version, note) {
    const actor = requireRole(ctx, ['auditor']);
    if (!DIR_ID_RE.test(dirId)) throw fail('INVALID_ARGUMENT', 'dirId không hợp lệ');
    const ver = parseIntStrict(version, 'version', 1);
    const cleanNote = note === undefined || note === null ? '' : note;
    if (typeof cleanNote !== 'string' || cleanNote.length > 1000) {
      throw fail('INVALID_ARGUMENT', 'note tối đa 1000 ký tự');
    }

    const baseKey = ctx.stub.createCompositeKey('base', [dirId, String(ver)]);
    const baseline = await this._requireState(ctx, baseKey, `Không tìm thấy baseline '${dirId}~${ver}'`);
    if (baseline.status !== 'PROPOSED') {
      throw fail('INVALID_STATE', `Chỉ duyệt được baseline 'PROPOSED', hiện tại '${baseline.status}'`);
    }
    if (actor.mspId === baseline.proposedBy.mspId) {
      throw fail('FORBIDDEN_SAME_ORG', `Người duyệt (${actor.mspId}) phải khác tổ chức người đề xuất (${baseline.proposedBy.mspId})`);
    }

    const dirKey = ctx.stub.createCompositeKey('dir', [dirId]);
    const dir = await this._requireState(ctx, dirKey, `Không tìm thấy thư mục '${dirId}'`);
    if (dir.activeBaselineVersion !== null && dir.activeBaselineVersion !== ver) {
      const prevKey = ctx.stub.createCompositeKey('base', [dirId, String(dir.activeBaselineVersion)]);
      const prev = await this._readState(ctx, prevKey);
      if (prev && prev.status === 'APPROVED') {
        prev.status = 'SUPERSEDED';
        await this._writeState(ctx, prevKey, prev);
      }
    }

    const now = txIsoTime(ctx);
    baseline.status = 'APPROVED';
    baseline.decidedBy = actor;
    baseline.decidedAt = now;
    baseline.decisionNote = cleanNote.trim() ? cleanNote : null;
    await this._writeState(ctx, baseKey, baseline);

    dir.activeBaselineVersion = ver;
    dir.updatedAt = now;
    await this._writeState(ctx, dirKey, dir);

    this._emit(ctx, 'BaselineApproved', {
      key: `base~${dirId}~${ver}`,
      txTimestamp: now,
      actor,
      dirId,
      version: ver,
      ftHash: baseline.ftHash,
      mtHash: baseline.mtHash
    });
    return JSON.stringify(baseline);
  }

  async rejectBaseline(ctx, dirId, version, note) {
    const actor = requireRole(ctx, ['auditor']);
    if (!DIR_ID_RE.test(dirId)) throw fail('INVALID_ARGUMENT', 'dirId không hợp lệ');
    const ver = parseIntStrict(version, 'version', 1);
    requireNonEmptyStr(note, 'note', 1000);

    const baseKey = ctx.stub.createCompositeKey('base', [dirId, String(ver)]);
    const baseline = await this._requireState(ctx, baseKey, `Không tìm thấy baseline '${dirId}~${ver}'`);
    if (baseline.status !== 'PROPOSED') {
      throw fail('INVALID_STATE', `Chỉ từ chối được baseline 'PROPOSED', hiện tại '${baseline.status}'`);
    }
    if (actor.mspId === baseline.proposedBy.mspId) {
      throw fail('FORBIDDEN_SAME_ORG', `Người từ chối (${actor.mspId}) phải khác tổ chức người đề xuất (${baseline.proposedBy.mspId})`);
    }

    const now = txIsoTime(ctx);
    baseline.status = 'REJECTED';
    baseline.decidedBy = actor;
    baseline.decidedAt = now;
    baseline.decisionNote = note;
    await this._writeState(ctx, baseKey, baseline);

    this._emit(ctx, 'BaselineRejected', {
      key: `base~${dirId}~${ver}`,
      txTimestamp: now,
      actor,
      dirId,
      version: ver,
      note
    });
    return JSON.stringify(baseline);
  }

  async getBaseline(ctx, dirId, version) {
    requireRole(ctx, ['admin', 'auditor', 'scanner']);
    if (!DIR_ID_RE.test(dirId)) throw fail('INVALID_ARGUMENT', 'dirId không hợp lệ');
    const ver = parseIntStrict(version, 'version', 1);
    const baseline = await this._requireState(
      ctx,
      ctx.stub.createCompositeKey('base', [dirId, String(ver)]),
      `Không tìm thấy baseline '${dirId}~${ver}'`
    );
    return JSON.stringify(baseline);
  }

  async getBaselineChunk(ctx, dirId, version, chunkNo) {
    requireRole(ctx, ['admin', 'auditor', 'scanner']);
    if (!DIR_ID_RE.test(dirId)) throw fail('INVALID_ARGUMENT', 'dirId không hợp lệ');
    const ver = parseIntStrict(version, 'version', 1);
    const cNo = parseIntStrict(chunkNo, 'chunkNo', 0);
    const chunk = await this._requireState(
      ctx,
      ctx.stub.createCompositeKey('bchunk', [dirId, String(ver), String(cNo)]),
      `Không tìm thấy baseline chunk '${dirId}~${ver}~${cNo}'`
    );
    return JSON.stringify(chunk);
  }

  async getActiveBaseline(ctx, dirId) {
    requireRole(ctx, ['admin', 'auditor', 'scanner']);
    if (!DIR_ID_RE.test(dirId)) throw fail('INVALID_ARGUMENT', 'dirId không hợp lệ');
    const dir = await this._requireState(ctx, ctx.stub.createCompositeKey('dir', [dirId]), `Không tìm thấy thư mục '${dirId}'`);
    if (dir.activeBaselineVersion === null) {
      throw fail('NOT_FOUND', `Thư mục '${dirId}' chưa có baseline APPROVED`);
    }
    const baseline = await this._requireState(
      ctx,
      ctx.stub.createCompositeKey('base', [dirId, String(dir.activeBaselineVersion)]),
      `Không tìm thấy baseline '${dirId}~${dir.activeBaselineVersion}'`
    );
    return JSON.stringify(baseline);
  }

  async listBaselines(ctx, dirId) {
    requireRole(ctx, ['admin', 'auditor']);
    if (!DIR_ID_RE.test(dirId)) throw fail('INVALID_ARGUMENT', 'dirId không hợp lệ');
    const list = await this._iteratePartial(ctx, 'base', [dirId]);
    list.sort((a, b) => a.version - b.version);
    return JSON.stringify(list);
  }

  // ==================== 3. KẾT QUẢ QUÉT (DAEMON) ====================

  async submitScanResult(ctx, scanId, dirId, headerJson) {
    const actor = requireRole(ctx, ['scanner']);
    if (!SCAN_ID_RE.test(scanId)) throw fail('INVALID_ARGUMENT', 'scanId không đúng định dạng');
    if (!DIR_ID_RE.test(dirId)) throw fail('INVALID_ARGUMENT', 'dirId không đúng định dạng');

    const dir = await this._requireState(ctx, ctx.stub.createCompositeKey('dir', [dirId]), `Không tìm thấy thư mục '${dirId}'`);
    if (dir.activeBaselineVersion === null) {
      throw fail('INVALID_STATE', `Thư mục '${dirId}' chưa có baseline APPROVED`);
    }

    const scanKey = ctx.stub.createCompositeKey('scan', [dirId, scanId]);
    if (await this._readState(ctx, scanKey)) {
      throw fail('ALREADY_EXISTS', `Kết quả quét '${scanId}' đã tồn tại`);
    }

    const h = parseJson(headerJson, 'headerJson');
    if (!h || typeof h !== 'object' || Array.isArray(h)) {
      throw fail('INVALID_ARGUMENT', 'headerJson phải là object');
    }
    if ('scanId' in h && h.scanId !== scanId) throw fail('INVALID_ARGUMENT', 'headerJson.scanId không khớp');
    if ('dirId' in h && h.dirId !== dirId) throw fail('INVALID_ARGUMENT', 'headerJson.dirId không khớp');

    const baselineVersion = parseIntStrict(h.baselineVersion, 'baselineVersion', 1);
    if (baselineVersion !== dir.activeBaselineVersion) {
      throw fail('INVALID_STATE', `baselineVersion (${baselineVersion}) không khớp activeBaselineVersion (${dir.activeBaselineVersion})`);
    }
    requireIsoDate(h.startedAt, 'startedAt');
    requireIsoDate(h.finishedAt, 'finishedAt');
    const durationMs = parseIntStrict(h.durationMs, 'durationMs', 0);
    const filesScanned = parseIntStrict(h.filesScanned, 'filesScanned', 0);
    requireSha256(h.ftHash, 'ftHash');
    requireSha256(h.mtHash, 'mtHash');
    if (h.verdict !== 'CLEAN' && h.verdict !== 'TAMPERED') {
      throw fail('INVALID_ARGUMENT', "verdict phải là 'CLEAN' hoặc 'TAMPERED'");
    }
    if (!h.summary || typeof h.summary !== 'object' || Array.isArray(h.summary)) {
      throw fail('INVALID_ARGUMENT', 'summary không hợp lệ');
    }
    const summaryKeys = ['unchanged', 'modified', 'timestomped', 'added', 'deleted'];
    const summary = {};
    for (const k of summaryKeys) {
      summary[k] = parseIntStrict(h.summary[k], `summary.${k}`, 0);
    }
    const findingsChunkCount = parseIntStrict(h.findingsChunkCount, 'findingsChunkCount', 0);

    const activeBase = await this._requireState(
      ctx,
      ctx.stub.createCompositeKey('base', [dirId, String(dir.activeBaselineVersion)]),
      'Không tìm thấy baseline đang hiệu lực'
    );
    const hashesMatch = h.ftHash === activeBase.ftHash && h.mtHash === activeBase.mtHash;
    if (hashesMatch && (h.verdict !== 'CLEAN' || findingsChunkCount !== 0)) {
      throw fail('INVALID_ARGUMENT', 'Hash trùng baseline nhưng verdict/findingsChunkCount không phải CLEAN/0');
    }
    if (!hashesMatch && h.verdict !== 'TAMPERED') {
      throw fail('INVALID_ARGUMENT', 'Hash khác baseline nhưng verdict không phải TAMPERED');
    }

    const scanResult = {
      docType: 'scanResult',
      scanId,
      dirId,
      baselineVersion,
      startedAt: h.startedAt,
      finishedAt: h.finishedAt,
      durationMs,
      filesScanned,
      ftHash: h.ftHash,
      mtHash: h.mtHash,
      verdict: h.verdict,
      summary,
      findingsChunkCount,
      scannerId: actor.enrollmentId,
      incidentId: null
    };

    const now = txIsoTime(ctx);
    await this._writeState(ctx, scanKey, scanResult);
    await this._writeState(ctx, ctx.stub.createCompositeKey('scanstate', [scanId]), { finalized: false, dirId });
    this._emit(ctx, 'ScanCompleted', {
      key: `scan~${dirId}~${scanId}`,
      txTimestamp: now,
      actor,
      dirId,
      scanId,
      verdict: scanResult.verdict
    });
    return JSON.stringify(scanResult);
  }

  async putScanFindingsChunk(ctx, scanId, chunkNo, findingsJson) {
    requireRole(ctx, ['scanner']);
    const cNo = parseIntStrict(chunkNo, 'chunkNo', 0);
    const { scan } = await this._findScanResult(ctx, scanId);
    const sState = await this._readState(ctx, ctx.stub.createCompositeKey('scanstate', [scanId]));
    if (sState && sState.finalized) {
      throw fail('INVALID_STATE', `Phiên quét '${scanId}' đã finalize, không thể thêm chunk`);
    }
    if (cNo >= scan.findingsChunkCount) {
      throw fail('INVALID_ARGUMENT', `chunkNo (${cNo}) vượt quá findingsChunkCount (${scan.findingsChunkCount})`);
    }

    const findings = parseJson(findingsJson, 'findingsJson');
    if (!Array.isArray(findings) || findings.length > 1000) {
      throw fail('INVALID_ARGUMENT', 'findingsJson phải là mảng tối đa 1000 phần tử');
    }
    for (let i = 0; i < findings.length; i++) {
      validateFinding(findings[i], i);
    }

    const chunk = {
      docType: 'scanFindings',
      scanId,
      chunkNo: cNo,
      findings
    };
    await this._writeState(ctx, ctx.stub.createCompositeKey('sfind', [scanId, String(cNo)]), chunk);
    return JSON.stringify(chunk);
  }

  async finalizeScan(ctx, scanId) {
    const actor = requireRole(ctx, ['scanner']);
    const { scanKey, scan } = await this._findScanResult(ctx, scanId);
    const stateKey = ctx.stub.createCompositeKey('scanstate', [scanId]);
    const sState = await this._readState(ctx, stateKey);
    if (sState && sState.finalized) {
      throw fail('INVALID_STATE', `Phiên quét '${scanId}' đã được finalize trước đó`);
    }

    const chunks = await this._iteratePartial(ctx, 'sfind', [scanId]);
    const byNo = new Map();
    for (const ch of chunks) byNo.set(ch.chunkNo, ch);

    const allFindings = [];
    for (let i = 0; i < scan.findingsChunkCount; i++) {
      const ch = byNo.get(i);
      if (!ch) throw fail('CHUNK_INCOMPLETE', `Thiếu findings chunk số ${i} cho '${scanId}'`);
      allFindings.push(...ch.findings);
    }

    const now = txIsoTime(ctx);
    if (scan.verdict === 'TAMPERED') {
      if (allFindings.length === 0) {
        throw fail('CHUNK_INCOMPLETE', `Scan '${scanId}' có verdict TAMPERED nhưng không có finding nào`);
      }
      let maxIdx = 0;
      for (const f of allFindings) {
        const idx = SEVERITIES.indexOf(f.severity);
        if (idx > maxIdx) maxIdx = idx;
      }
      const severity = SEVERITIES[maxIdx];
      const incidentId = `INC-${scanId}`;
      const incKey = ctx.stub.createCompositeKey('inc', [incidentId]);
      if (await this._readState(ctx, incKey)) {
        throw fail('ALREADY_EXISTS', `Sự cố '${incidentId}' đã tồn tại`);
      }
      const incident = {
        docType: 'incident',
        incidentId,
        scanId,
        dirId: scan.dirId,
        severity,
        status: 'OPEN',
        findingCount: allFindings.length,
        openedAt: now,
        ackBy: null,
        ackAt: null,
        resolvedBy: null,
        resolvedAt: null,
        resolutionNote: null,
        closedBy: null,
        closedAt: null,
        closeNote: null
      };
      await this._writeState(ctx, incKey, incident);
      scan.incidentId = incidentId;
      await this._writeState(ctx, scanKey, scan);
      this._emit(ctx, 'IncidentOpened', {
        key: `inc~${incidentId}`,
        txTimestamp: now,
        actor,
        incidentId,
        scanId,
        dirId: scan.dirId,
        severity,
        findingCount: allFindings.length
      });
    }

    await this._writeState(ctx, stateKey, { finalized: true, dirId: scan.dirId });
    return JSON.stringify(scan);
  }

  async getScanResult(ctx, scanId) {
    requireRole(ctx, ['admin', 'auditor']);
    const { scan } = await this._findScanResult(ctx, scanId);
    return JSON.stringify(scan);
  }

  async getScanFindings(ctx, scanId, chunkNo) {
    requireRole(ctx, ['admin', 'auditor']);
    if (!SCAN_ID_RE.test(scanId)) throw fail('INVALID_ARGUMENT', 'scanId không hợp lệ');
    const cNo = parseIntStrict(chunkNo, 'chunkNo', 0);
    const chunk = await this._requireState(
      ctx,
      ctx.stub.createCompositeKey('sfind', [scanId, String(cNo)]),
      `Không tìm thấy findings chunk '${scanId}~${cNo}'`
    );
    return JSON.stringify(chunk);
  }

  async listScanResults(ctx, dirId, limit) {
    requireRole(ctx, ['admin', 'auditor']);
    if (!DIR_ID_RE.test(dirId)) throw fail('INVALID_ARGUMENT', 'dirId không hợp lệ');
    const rawLim = limit === undefined || limit === null || String(limit).trim() === '' ? 50 : limit;
    const lim = parseIntStrict(rawLim, 'limit', 1, 200);
    const scans = await this._iteratePartial(ctx, 'scan', [dirId]);
    scans.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return JSON.stringify(scans.slice(0, lim));
  }

  // ==================== 4. SỰ CỐ ====================

  async acknowledgeIncident(ctx, incidentId) {
    const actor = requireRole(ctx, ['admin']);
    if (!INC_ID_RE.test(incidentId)) throw fail('INVALID_ARGUMENT', 'incidentId không hợp lệ');
    const incKey = ctx.stub.createCompositeKey('inc', [incidentId]);
    const inc = await this._requireState(ctx, incKey, `Không tìm thấy sự cố '${incidentId}'`);
    if (inc.status !== 'OPEN') {
      throw fail('INVALID_STATE', `Chỉ tiếp nhận được sự cố 'OPEN', hiện tại '${inc.status}'`);
    }
    const now = txIsoTime(ctx);
    inc.status = 'ACKNOWLEDGED';
    inc.ackBy = actor;
    inc.ackAt = now;
    await this._writeState(ctx, incKey, inc);
    this._emit(ctx, 'IncidentUpdated', {
      key: `inc~${incidentId}`,
      txTimestamp: now,
      actor,
      incidentId,
      status: inc.status
    });
    return JSON.stringify(inc);
  }

  async resolveIncident(ctx, incidentId, note) {
    const actor = requireRole(ctx, ['admin']);
    if (!INC_ID_RE.test(incidentId)) throw fail('INVALID_ARGUMENT', 'incidentId không hợp lệ');
    requireNonEmptyStr(note, 'note', 2000);
    const incKey = ctx.stub.createCompositeKey('inc', [incidentId]);
    const inc = await this._requireState(ctx, incKey, `Không tìm thấy sự cố '${incidentId}'`);
    if (inc.status !== 'ACKNOWLEDGED') {
      throw fail('INVALID_STATE', `Chỉ xử lý xong được sự cố 'ACKNOWLEDGED', hiện tại '${inc.status}'`);
    }
    const now = txIsoTime(ctx);
    inc.status = 'RESOLVED';
    inc.resolvedBy = actor;
    inc.resolvedAt = now;
    inc.resolutionNote = note;
    await this._writeState(ctx, incKey, inc);
    this._emit(ctx, 'IncidentUpdated', {
      key: `inc~${incidentId}`,
      txTimestamp: now,
      actor,
      incidentId,
      status: inc.status
    });
    return JSON.stringify(inc);
  }

  async closeIncident(ctx, incidentId, note) {
    const actor = requireRole(ctx, ['auditor']);
    if (!INC_ID_RE.test(incidentId)) throw fail('INVALID_ARGUMENT', 'incidentId không hợp lệ');
    const cleanNote = note === undefined || note === null ? '' : note;
    if (typeof cleanNote !== 'string' || cleanNote.length > 2000) {
      throw fail('INVALID_ARGUMENT', 'note tối đa 2000 ký tự');
    }
    const incKey = ctx.stub.createCompositeKey('inc', [incidentId]);
    const inc = await this._requireState(ctx, incKey, `Không tìm thấy sự cố '${incidentId}'`);
    if (inc.status !== 'RESOLVED') {
      throw fail('INVALID_STATE', `Chỉ đóng được sự cố 'RESOLVED', hiện tại '${inc.status}'`);
    }
    if (inc.resolvedBy && actor.mspId === inc.resolvedBy.mspId) {
      throw fail('FORBIDDEN_SAME_ORG', `Người đóng (${actor.mspId}) phải khác tổ chức người xử lý (${inc.resolvedBy.mspId})`);
    }
    const now = txIsoTime(ctx);
    inc.status = 'CLOSED';
    inc.closedBy = actor;
    inc.closedAt = now;
    inc.closeNote = cleanNote.trim() ? cleanNote : null;
    await this._writeState(ctx, incKey, inc);
    this._emit(ctx, 'IncidentUpdated', {
      key: `inc~${incidentId}`,
      txTimestamp: now,
      actor,
      incidentId,
      status: inc.status
    });
    return JSON.stringify(inc);
  }

  async getIncident(ctx, incidentId) {
    requireRole(ctx, ['admin', 'auditor']);
    if (!INC_ID_RE.test(incidentId)) throw fail('INVALID_ARGUMENT', 'incidentId không hợp lệ');
    const inc = await this._requireState(ctx, ctx.stub.createCompositeKey('inc', [incidentId]), `Không tìm thấy sự cố '${incidentId}'`);
    return JSON.stringify(inc);
  }

  async listIncidents(ctx, status) {
    requireRole(ctx, ['admin', 'auditor']);
    const st = typeof status === 'string' ? status.trim() : '';
    if (st && !INCIDENT_STATUSES.has(st)) {
      throw fail('INVALID_ARGUMENT', `status '${st}' không hợp lệ`);
    }
    let items;
    if (typeof ctx.stub.getQueryResult === 'function') {
      const selector = st ? { docType: 'incident', status: st } : { docType: 'incident' };
      const iter = await ctx.stub.getQueryResult(JSON.stringify({ selector }));
      items = await this._collectIterator(iter);
    } else {
      items = await this._iteratePartial(ctx, 'inc', []);
      if (st) items = items.filter((i) => i.status === st);
    }
    items.sort((a, b) => b.openedAt.localeCompare(a.openedAt));
    return JSON.stringify(items);
  }

  // ==================== 5. KIỂM TOÁN / CHỨNG THỰC ====================

  async getHistory(ctx, key) {
    requireRole(ctx, ['admin', 'auditor']);
    requireNonEmptyStr(key, 'key', 512);
    let ledgerKey = key;
    if (!key.startsWith('\u0000') && key.includes('~')) {
      const [objType, ...attrs] = key.split('~');
      ledgerKey = ctx.stub.createCompositeKey(objType, attrs);
    }
    const iter = await ctx.stub.getHistoryForKey(ledgerKey);
    const out = [];
    try {
      while (true) {
        const res = await iter.next();
        if (res.value && (res.value.txId || (res.value.value && res.value.value.length > 0))) {
          const rec = res.value;
          let value = null;
          if (!rec.isDelete && rec.value && rec.value.length > 0) {
            const raw = rec.value.toString('utf8');
            try {
              value = JSON.parse(raw);
            } catch {
              value = raw;
            }
          }
          out.push({
            txId: rec.txId,
            timestamp: tsToIso(rec.timestamp),
            isDelete: Boolean(rec.isDelete),
            value
          });
        }
        if (res.done) break;
      }
    } finally {
      await iter.close();
    }
    return JSON.stringify(out);
  }

  async verifyAttestation(ctx, dirId, ftHash) {
    requireRole(ctx, ['admin', 'auditor']);
    if (!DIR_ID_RE.test(dirId)) throw fail('INVALID_ARGUMENT', 'dirId không hợp lệ');
    requireSha256(ftHash, 'ftHash');
    const dir = await this._requireState(ctx, ctx.stub.createCompositeKey('dir', [dirId]), `Không tìm thấy thư mục '${dirId}'`);
    if (dir.activeBaselineVersion === null) {
      return JSON.stringify({
        dirId,
        verified: false,
        ftHash,
        baselineVersion: null,
        approvedBy: null,
        approvedAt: null,
        expectedFtHash: null
      });
    }
    const base = await this._requireState(
      ctx,
      ctx.stub.createCompositeKey('base', [dirId, String(dir.activeBaselineVersion)]),
      `Không tìm thấy baseline '${dirId}~${dir.activeBaselineVersion}'`
    );
    return JSON.stringify({
      dirId,
      verified: base.ftHash === ftHash,
      ftHash,
      baselineVersion: base.version,
      approvedBy: base.decidedBy,
      approvedAt: base.decidedAt,
      expectedFtHash: base.ftHash
    });
  }
}

module.exports = DocsAppContract;
