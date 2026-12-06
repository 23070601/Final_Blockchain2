'use strict';
const fs = require('fs');
const path = require('path');

const jstr = (v) => (v === undefined || v === null ? null : JSON.stringify(v));
const jparse = (v) => (v === null || v === undefined ? null : typeof v === 'string' ? JSON.parse(v) : v);
const bool = (v) => v === true || v === 1 || v === '1' || v === 't';
const iso = (v) => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v));
const num = (v) => (v === null || v === undefined ? null : Number(v));
const trim = (v) => (typeof v === 'string' ? v.trim() : v);

/**
 * Lớp truy cập dữ liệu dùng SQL chuẩn (PostgreSQL; chạy được cả SQLite cho dev/test).
 * Mọi hàm upsert* là idempotent để Block Listener có thể xử lý lại cùng một sự kiện an toàn.
 */
class SqlDb {
  constructor(connector) {
    this.c = connector;
  }

  async init() {
    await this.c.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  }

  async close() {
    await this.c.close();
  }

  q(text, params) {
    return this.c.query(text, params);
  }

  // ===================== USERS =====================
  _user(r) {
    return r && { id: num(r.user_id), username: r.username, passwordHash: r.password_hash, fullName: r.full_name, role: r.role, active: bool(r.active), lastLoginAt: iso(r.last_login_at), createdAt: iso(r.created_at) };
  }
  async countUsers() {
    return num((await this.q('SELECT COUNT(*) AS n FROM users')).rows[0].n);
  }
  async getUserByUsername(username) {
    return this._user((await this.q('SELECT * FROM users WHERE username = $1', [username])).rows[0]);
  }
  async getUserById(id) {
    return this._user((await this.q('SELECT * FROM users WHERE user_id = $1', [id])).rows[0]);
  }
  async listUsers() {
    return (await this.q('SELECT * FROM users ORDER BY user_id')).rows.map((r) => this._user(r));
  }
  async createUser({ username, passwordHash, fullName, role }) {
    const r = await this.q('INSERT INTO users (username, password_hash, full_name, role) VALUES ($1,$2,$3,$4) RETURNING *', [username, passwordHash, fullName, role]);
    return this._user(r.rows[0]);
  }
  async updateUser(id, patch) {
    const sets = [];
    const params = [];
    const add = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };
    if (patch.role !== undefined) add('role', patch.role);
    if (patch.active !== undefined) add('active', patch.active);
    if (patch.fullName !== undefined) add('full_name', patch.fullName);
    if (patch.passwordHash !== undefined) add('password_hash', patch.passwordHash);
    if (!sets.length) return this.getUserById(id);
    params.push(id);
    await this.q(`UPDATE users SET ${sets.join(', ')} WHERE user_id = $${params.length}`, params);
    return this.getUserById(id);
  }
  async touchLogin(id) {
    await this.q('UPDATE users SET last_login_at = $1 WHERE user_id = $2', [new Date().toISOString(), id]);
  }

  // ===================== DIRECTORIES =====================
  _dir(r) {
    return r && {
      dirId: r.dir_id, name: r.name, path: r.path, scanCron: r.scan_cron, enabled: bool(r.enabled),
      excludePatterns: jparse(r.exclude_patterns) || [], activeBaselineVersion: num(r.active_baseline_version),
      latestBaselineVersion: num(r.latest_baseline_version), createdBy: jparse(r.created_by), createdAt: iso(r.created_at), updatedAt: iso(r.updated_at)
    };
  }
  async upsertDirectory(d) {
    await this.q(
      `INSERT INTO monitored_directories (dir_id,name,path,scan_cron,enabled,exclude_patterns,active_baseline_version,latest_baseline_version,created_by,created_at,updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (dir_id) DO UPDATE SET name=EXCLUDED.name, path=EXCLUDED.path, scan_cron=EXCLUDED.scan_cron, enabled=EXCLUDED.enabled,
         exclude_patterns=EXCLUDED.exclude_patterns, active_baseline_version=EXCLUDED.active_baseline_version,
         latest_baseline_version=EXCLUDED.latest_baseline_version, updated_at=EXCLUDED.updated_at`,
      [d.dirId, d.name, d.path, d.scanCron, d.enabled, jstr(d.excludePatterns || []), d.activeBaselineVersion ?? null, d.latestBaselineVersion ?? 0, jstr(d.createdBy), d.createdAt, d.updatedAt]
    );
  }
  async getDirectory(id) {
    return this._dir((await this.q('SELECT * FROM monitored_directories WHERE dir_id = $1', [id])).rows[0]);
  }
  async listDirectories() {
    return (await this.q('SELECT * FROM monitored_directories ORDER BY dir_id')).rows.map((r) => this._dir(r));
  }

  // ===================== BASELINES =====================
  _base(r) {
    return r && {
      dirId: r.dir_id, version: num(r.version), status: r.status, ftHash: trim(r.ft_hash), mtHash: trim(r.mt_hash), fileCount: num(r.file_count),
      totalBytes: num(r.total_bytes), chunkSize: num(r.chunk_size), chunkCount: num(r.chunk_count), proposedBy: jparse(r.proposed_by),
      proposedAt: iso(r.proposed_at), decidedBy: jparse(r.decided_by), decidedAt: iso(r.decided_at), decisionNote: r.decision_note, txId: r.tx_id,
      dirName: r.dir_name
    };
  }
  async upsertBaseline(b) {
    await this.q(
      `INSERT INTO baselines (dir_id,version,status,ft_hash,mt_hash,file_count,total_bytes,chunk_size,chunk_count,proposed_by,proposed_at,decided_by,decided_at,decision_note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (dir_id,version) DO UPDATE SET status=EXCLUDED.status, ft_hash=EXCLUDED.ft_hash, mt_hash=EXCLUDED.mt_hash,
         file_count=EXCLUDED.file_count, total_bytes=EXCLUDED.total_bytes, chunk_size=EXCLUDED.chunk_size, chunk_count=EXCLUDED.chunk_count,
         decided_by=EXCLUDED.decided_by, decided_at=EXCLUDED.decided_at, decision_note=EXCLUDED.decision_note`,
      [b.dirId, b.version, b.status, b.ftHash, b.mtHash, b.fileCount, b.totalBytes, b.chunkSize, b.chunkCount, jstr(b.proposedBy), b.proposedAt, jstr(b.decidedBy), b.decidedAt ?? null, b.decisionNote ?? null]
    );
  }
  async setBaselineTx(dirId, version, txId) {
    await this.q('UPDATE baselines SET tx_id = $1 WHERE dir_id = $2 AND version = $3', [txId, dirId, version]);
  }
  async getBaseline(dirId, version) {
    return this._base((await this.q('SELECT b.*, d.name AS dir_name FROM baselines b LEFT JOIN monitored_directories d ON d.dir_id = b.dir_id WHERE b.dir_id = $1 AND b.version = $2', [dirId, version])).rows[0]);
  }
  async listBaselines(dirId) {
    return (await this.q('SELECT b.*, d.name AS dir_name FROM baselines b LEFT JOIN monitored_directories d ON d.dir_id = b.dir_id WHERE b.dir_id = $1 ORDER BY b.version DESC', [dirId])).rows.map((r) => this._base(r));
  }
  async listBaselinesByStatus(status) {
    return (await this.q('SELECT b.*, d.name AS dir_name FROM baselines b LEFT JOIN monitored_directories d ON d.dir_id = b.dir_id WHERE b.status = $1 ORDER BY b.proposed_at', [status])).rows.map((r) => this._base(r));
  }

  // ===================== SCANS =====================
  _scan(r) {
    return r && {
      scanId: r.scan_id, dirId: r.dir_id, dirName: r.dir_name, baselineVersion: num(r.baseline_version), startedAt: iso(r.started_at), finishedAt: iso(r.finished_at),
      durationMs: num(r.duration_ms), filesScanned: num(r.files_scanned), ftHash: trim(r.ft_hash), mtHash: trim(r.mt_hash), verdict: r.verdict,
      summary: jparse(r.summary), findingsChunkCount: num(r.findings_chunk_count), scannerId: r.scanner_id, incidentId: r.incident_id, txId: r.tx_id
    };
  }
  async upsertScan(s, txId) {
    await this.q(
      `INSERT INTO scan_runs (scan_id,dir_id,baseline_version,started_at,finished_at,duration_ms,files_scanned,ft_hash,mt_hash,verdict,summary,findings_chunk_count,scanner_id,incident_id,tx_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT (scan_id) DO UPDATE SET verdict=EXCLUDED.verdict, summary=EXCLUDED.summary, findings_chunk_count=EXCLUDED.findings_chunk_count,
         incident_id=EXCLUDED.incident_id, tx_id=COALESCE(EXCLUDED.tx_id, scan_runs.tx_id)`,
      [s.scanId, s.dirId, s.baselineVersion, s.startedAt, s.finishedAt, s.durationMs, s.filesScanned, s.ftHash, s.mtHash, s.verdict, jstr(s.summary), s.findingsChunkCount, s.scannerId, s.incidentId ?? null, txId ?? null]
    );
  }
  async replaceFindings(scanId, findings) {
    await this.q('DELETE FROM scan_findings WHERE scan_id = $1', [scanId]);
    let seq = 0;
    for (const f of findings) {
      await this.q(
        'INSERT INTO scan_findings (scan_id,seq,path,type,severity,expected,actual,mtime_forged,mtime_direction) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [scanId, seq++, f.path, f.type, f.severity, jstr(f.expected), jstr(f.actual), !!f.mtimeForged, f.mtimeDirection ?? null]
      );
    }
  }
  async getScan(id) {
    return this._scan((await this.q('SELECT s.*, d.name AS dir_name FROM scan_runs s LEFT JOIN monitored_directories d ON d.dir_id = s.dir_id WHERE s.scan_id = $1', [id])).rows[0]);
  }
  _scanWhere({ dirId, verdict, from, to }) {
    const w = [];
    const p = [];
    if (dirId) { p.push(dirId); w.push(`s.dir_id = $${p.length}`); }
    if (verdict) { p.push(verdict); w.push(`s.verdict = $${p.length}`); }
    if (from) { p.push(from); w.push(`s.started_at >= $${p.length}`); }
    if (to) { p.push(to); w.push(`s.started_at <= $${p.length}`); }
    return { where: w.length ? 'WHERE ' + w.join(' AND ') : '', p };
  }
  async listScans(f = {}) {
    const { where, p } = this._scanWhere(f);
    p.push(Math.min(f.limit || 50, 500), f.offset || 0);
    const rows = (await this.q(
      `SELECT s.*, d.name AS dir_name FROM scan_runs s LEFT JOIN monitored_directories d ON d.dir_id = s.dir_id ${where} ORDER BY s.started_at DESC, s.scan_id DESC LIMIT $${p.length - 1} OFFSET $${p.length}`, p
    )).rows;
    return rows.map((r) => this._scan(r));
  }
  async countScans(f = {}) {
    const { where, p } = this._scanWhere(f);
    return num((await this.q(`SELECT COUNT(*) AS n FROM scan_runs s ${where}`, p)).rows[0].n);
  }
  async latestScan(dirId) {
    return (await this.listScans({ dirId, limit: 1 }))[0] || null;
  }
  _finding(r) {
    return { path: r.path, type: r.type, severity: r.severity, expected: jparse(r.expected), actual: jparse(r.actual), mtimeForged: bool(r.mtime_forged), mtimeDirection: r.mtime_direction };
  }
  async getFindings(scanId, { type, limit = 1000, offset = 0 } = {}) {
    const p = [scanId];
    let w = 'scan_id = $1';
    if (type) { p.push(type); w += ` AND type = $${p.length}`; }
    p.push(limit, offset);
    return (await this.q(`SELECT * FROM scan_findings WHERE ${w} ORDER BY seq LIMIT $${p.length - 1} OFFSET $${p.length}`, p)).rows.map((r) => this._finding(r));
  }
  async countFindings(scanId, type) {
    const p = [scanId];
    let w = 'scan_id = $1';
    if (type) { p.push(type); w += ' AND type = $2'; }
    return num((await this.q(`SELECT COUNT(*) AS n FROM scan_findings WHERE ${w}`, p)).rows[0].n);
  }

  // ===================== INCIDENTS =====================
  _inc(r) {
    return r && {
      incidentId: r.incident_id, scanId: r.scan_id, dirId: r.dir_id, dirName: r.dir_name, severity: r.severity, status: r.status, findingCount: num(r.finding_count),
      openedAt: iso(r.opened_at), ackBy: jparse(r.ack_by), ackAt: iso(r.ack_at), resolvedBy: jparse(r.resolved_by), resolvedAt: iso(r.resolved_at),
      resolutionNote: r.resolution_note, closedBy: jparse(r.closed_by), closedAt: iso(r.closed_at), closeNote: r.close_note
    };
  }
  async upsertIncident(i) {
    await this.q(
      `INSERT INTO incidents (incident_id,scan_id,dir_id,severity,status,finding_count,opened_at,ack_by,ack_at,resolved_by,resolved_at,resolution_note,closed_by,closed_at,close_note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT (incident_id) DO UPDATE SET status=EXCLUDED.status, severity=EXCLUDED.severity, finding_count=EXCLUDED.finding_count,
         ack_by=EXCLUDED.ack_by, ack_at=EXCLUDED.ack_at, resolved_by=EXCLUDED.resolved_by, resolved_at=EXCLUDED.resolved_at,
         resolution_note=EXCLUDED.resolution_note, closed_by=EXCLUDED.closed_by, closed_at=EXCLUDED.closed_at, close_note=EXCLUDED.close_note`,
      [i.incidentId, i.scanId, i.dirId, i.severity, i.status, i.findingCount, i.openedAt, jstr(i.ackBy), i.ackAt ?? null, jstr(i.resolvedBy), i.resolvedAt ?? null, i.resolutionNote ?? null, jstr(i.closedBy), i.closedAt ?? null, i.closeNote ?? null]
    );
  }
  async getIncident(id) {
    return this._inc((await this.q('SELECT i.*, d.name AS dir_name FROM incidents i LEFT JOIN monitored_directories d ON d.dir_id = i.dir_id WHERE i.incident_id = $1', [id])).rows[0]);
  }
  async listIncidents({ status, dirId, severity, limit = 500 } = {}) {
    const w = [];
    const p = [];
    if (status) { p.push(status); w.push(`i.status = $${p.length}`); }
    if (dirId) { p.push(dirId); w.push(`i.dir_id = $${p.length}`); }
    if (severity) { p.push(severity); w.push(`i.severity = $${p.length}`); }
    p.push(limit);
    return (await this.q(
      `SELECT i.*, d.name AS dir_name FROM incidents i LEFT JOIN monitored_directories d ON d.dir_id = i.dir_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY i.opened_at DESC LIMIT $${p.length}`, p
    )).rows.map((r) => this._inc(r));
  }
  async incidentCounts() {
    const out = { OPEN: 0, ACKNOWLEDGED: 0, RESOLVED: 0, CLOSED: 0 };
    for (const r of (await this.q('SELECT status, COUNT(*) AS n FROM incidents GROUP BY status')).rows) out[r.status] = num(r.n);
    return out;
  }

  // ===================== LEDGER EVENTS =====================
  _ev(r) {
    return r && { eventId: num(r.event_id), blockNumber: num(r.block_number), txId: r.tx_id, eventName: r.event_name, key: r.ledger_key, txTimestamp: iso(r.tx_timestamp), actor: jparse(r.actor), payload: jparse(r.payload), appUser: r.app_user };
  }
  async insertEvent(e) {
    await this.q(
      `INSERT INTO ledger_events (block_number,tx_id,event_name,ledger_key,tx_timestamp,actor,payload,app_user)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (tx_id,event_name,ledger_key) DO NOTHING`,
      [e.blockNumber, e.txId, e.eventName, e.key, e.txTimestamp, jstr(e.actor), jstr(e.payload), e.appUser ?? null]
    );
  }
  async setEventAppUser(txId, appUser) {
    await this.q('UPDATE ledger_events SET app_user = $1 WHERE tx_id = $2 AND app_user IS NULL', [appUser, txId]);
  }
  async listEvents({ limit = 50, beforeBlock = null, txId = null, key = null } = {}) {
    const w = [];
    const p = [];
    if (beforeBlock !== null && beforeBlock !== undefined) { p.push(beforeBlock); w.push(`block_number < $${p.length}`); }
    if (txId) { p.push(txId); w.push(`tx_id = $${p.length}`); }
    if (key) { p.push(key); w.push(`ledger_key = $${p.length}`); }
    p.push(limit);
    return (await this.q(`SELECT * FROM ledger_events ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY block_number DESC, event_id DESC LIMIT $${p.length}`, p)).rows.map((r) => this._ev(r));
  }
  async eventStats() {
    const r = (await this.q('SELECT COUNT(DISTINCT tx_id) AS tx, MAX(block_number) AS maxb, COUNT(*) AS ev FROM ledger_events')).rows[0];
    return { txCount: num(r.tx) || 0, maxBlock: num(r.maxb), eventCount: num(r.ev) || 0 };
  }

  // ===================== MAINTENANCE =====================
  /** Xóa toàn bộ read model (giữ nguyên users) để dựng lại từ sổ cái. */
  async wipeProjection() {
    for (const t of ['ledger_events', 'scan_findings', 'incidents', 'scan_runs', 'baselines', 'monitored_directories']) {
      await this.q(`DELETE FROM ${t}`);
    }
  }
}

module.exports = { SqlDb };
