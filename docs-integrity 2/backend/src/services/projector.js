'use strict';
/**
 * Projector = Block Listener + read-model builder.
 * The Fabric ledger is the source of truth. Every chaincode event is turned into an idempotent upsert of the
 * PostgreSQL read model and pushed to browsers over SSE. resync() rebuilds the whole read model from the ledger,
 * which is how the system self-heals if PostgreSQL data is deleted or tampered with.
 */
const EVENT_SSE = {
  DirectoryCreated: 'directory.updated', DirectoryUpdated: 'directory.updated',
  BaselineProposed: 'baseline.proposed', BaselineApproved: 'baseline.approved', BaselineRejected: 'baseline.rejected',
  ScanCompleted: 'scan.completed', IncidentOpened: 'incident.opened', IncidentUpdated: 'incident.updated'
};
const INCIDENT_FN = { ACKNOWLEDGED: 'acknowledgeIncident', RESOLVED: 'resolveIncident', CLOSED: 'closeIncident' };
const EVENT_FN = {
  DirectoryCreated: 'createDirectory', DirectoryUpdated: 'updateDirectory', BaselineProposed: 'submitBaseline',
  BaselineApproved: 'approveBaseline', BaselineRejected: 'rejectBaseline', ScanCompleted: 'submitScanResult', IncidentOpened: 'finalizeScan'
};

class Projector {
  constructor({ db, ledger, hub, notifier = null, log = console }) {
    this.db = db;
    this.ledger = ledger;
    this.hub = hub;
    this.notifier = notifier;
    this.log = log;
    this._chain = Promise.resolve();
    this._unsub = null;
    this.lastEventAt = null;
    this.lastError = null;
    this.appUsers = new Map(); // txId -> application username that triggered it (audit trail)
  }

  // ---------- reading from the ledger into the DB ----------
  async refreshDirectory(dirId) {
    const d = await this.ledger.evaluate('admin', 'getDirectory', [dirId]);
    await this.db.upsertDirectory(d);
    return d;
  }

  async refreshBaselines(dirId) {
    const list = await this.ledger.evaluate('admin', 'listBaselines', [dirId]);
    for (const b of list) await this.db.upsertBaseline(b);
    return list;
  }

  async refreshScan(scanId, txId = null) {
    const scan = await this.ledger.evaluate('admin', 'getScanResult', [scanId]);
    if (!(await this.db.getDirectory(scan.dirId))) await this.refreshDirectory(scan.dirId);
    await this.db.upsertScan(scan, txId);
    const findings = [];
    for (let i = 0; i < scan.findingsChunkCount; i++) {
      try {
        const chunk = await this.ledger.evaluate('admin', 'getScanFindings', [scanId, i]);
        findings.push(...chunk.findings);
      } catch (err) {
        if (err.code !== 'NOT_FOUND') throw err; // chunk not written yet; a later event refreshes again
      }
    }
    if (scan.findingsChunkCount === 0 || findings.length > 0) await this.db.replaceFindings(scanId, findings);
    return scan;
  }

  async refreshIncident(incidentId) {
    const inc = await this.ledger.evaluate('admin', 'getIncident', [incidentId]);
    await this.db.upsertIncident(inc);
    return inc;
  }

  // ---------- event handling ----------
  /** Serialises event handling so database writes happen in ledger order. */
  handleEvent(evt, opts = {}) {
    const run = this._chain.then(() => this._handle(evt, opts));
    this._chain = run.catch(() => {});
    return run;
  }

  async _handle(evt, { live = true } = {}) {
    const p = evt.payload || {};
    this.lastEventAt = new Date().toISOString();
    try {
      await this.db.insertEvent({
        blockNumber: evt.blockNumber, txId: evt.transactionId, eventName: evt.eventName,
        key: p.key || evt.eventName, txTimestamp: p.txTimestamp || new Date().toISOString(), actor: p.actor || null, payload: p,
        appUser: this.appUsers.get(evt.transactionId) || null
      });
      const name = evt.eventName;
      if (name === 'DirectoryCreated' || name === 'DirectoryUpdated') {
        await this.refreshDirectory(p.dirId);
      } else if (name === 'BaselineProposed' || name === 'BaselineApproved' || name === 'BaselineRejected') {
        await this.refreshDirectory(p.dirId);
        await this.refreshBaselines(p.dirId);
        await this.db.setBaselineTx(p.dirId, p.version ?? this._versionFromKey(p.key), evt.transactionId);
      } else if (name === 'ScanCompleted') {
        await this.refreshScan(p.scanId, evt.transactionId);
      } else if (name === 'IncidentOpened') {
        await this.refreshScan(p.scanId);
        await this.refreshIncident(p.incidentId);
      } else if (name === 'IncidentUpdated') {
        await this.refreshIncident(p.incidentId);
      }
      if (live) {
        const sse = EVENT_SSE[name] || 'ledger.event';
        this.hub.broadcast(sse, this._summary(evt));
        if (this.notifier && (name === 'IncidentOpened' || name === 'BaselineProposed')) {
          this.notifier.notify(name, p).catch((e) => this.log.warn?.(`[notify] ${e.message}`));
        }
      }
      this.lastError = null;
    } catch (err) {
      this.lastError = err.message;
      this.log.warn?.(`[projector] failed to project ${evt.eventName} (block ${evt.blockNumber}): ${err.message}`);
      throw err;
    }
  }

  _versionFromKey(key) {
    const m = /^base~DIR-\d{4}~(\d+)$/.exec(key || '');
    return m ? Number(m[1]) : null;
  }

  _summary(evt) {
    const p = evt.payload || {};
    return {
      event: evt.eventName, blockNumber: evt.blockNumber, txId: evt.transactionId, dirId: p.dirId || null, version: p.version ?? null,
      scanId: p.scanId || null, incidentId: p.incidentId || null, verdict: p.verdict || null, severity: p.severity || null, status: p.status || null,
      findingCount: p.findingCount ?? null, actor: p.actor || null, at: p.txTimestamp || new Date().toISOString()
    };
  }

  /** Ledger function name for a stored event (used by the Explorer). */
  static functionOf(ev) {
    if (ev.eventName === 'IncidentUpdated') return INCIDENT_FN[ev.payload && ev.payload.status] || 'updateIncident';
    return EVENT_FN[ev.eventName] || ev.eventName;
  }

  // ---------- lifecycle ----------
  start() {
    if (this._unsub) return;
    this._unsub = this.ledger.onEvent((e) => this.handleEvent(e, { live: true }).catch(() => {}), { onError: (err) => this.log.warn?.(`[listener] ${err.message}`) });
  }

  stop() {
    if (this._unsub) this._unsub();
    this._unsub = null;
  }

  /** Rebuild the whole read model from the ledger. */
  async resync() {
    await this._chain.catch(() => {});
    await this.db.wipeProjection();
    const dirs = await this.ledger.evaluate('admin', 'listDirectories');
    for (const d of dirs) {
      await this.db.upsertDirectory(d);
      await this.refreshBaselines(d.dirId);
      const scans = await this.ledger.evaluate('admin', 'listScanResults', [d.dirId, 200]);
      for (const s of scans) await this.refreshScan(s.scanId);
    }
    const incidents = await this.ledger.evaluate('admin', 'listIncidents', ['']);
    for (const i of incidents) await this.db.upsertIncident(i);
    let events = 0;
    await this.ledger.replayEvents(async (e) => {
      const p = e.payload || {};
      await this.db.insertEvent({ blockNumber: e.blockNumber, txId: e.transactionId, eventName: e.eventName, key: p.key || e.eventName, txTimestamp: p.txTimestamp || new Date().toISOString(), actor: p.actor || null, payload: p });
      if (/^Baseline/.test(e.eventName)) await this.db.setBaselineTx(p.dirId, p.version ?? this._versionFromKey(p.key), e.transactionId);
      if (e.eventName === 'ScanCompleted') await this.db.upsertScan(await this.ledger.evaluate('admin', 'getScanResult', [p.scanId]), e.transactionId);
      events += 1;
    });
    this.hub.broadcast('resync.completed', { directories: dirs.length, incidents: incidents.length, events });
    return { directories: dirs.length, incidents: incidents.length, events };
  }
}

module.exports = { Projector };
