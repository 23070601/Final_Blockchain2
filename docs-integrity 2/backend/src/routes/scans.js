'use strict';
const { notFound, conflict } = require('../lib/errors');
const { accepted } = require('../app');
const { buildDiffTree } = require('../lib/diff');
const { scanCsv, scanPdf } = require('../services/reports');
const { sendBuffer } = require('../lib/http');
const v = require('../lib/validate');

module.exports = (ctx) => {
  const { db, projector, daemon, jobs, RAW } = ctx;

  async function requireScan(id) {
    v.scanId(id);
    const s = await db.getScan(id);
    if (!s) throw notFound(`Scan ${id} not found`);
    return s;
  }

  const filterOf = (q) => ({
    dirId: q.dirId ? v.dirId(q.dirId) : undefined,
    verdict: v.enumOf(q.verdict, 'verdict', ['CLEAN', 'TAMPERED']),
    from: v.isoDate(q.from, 'from'),
    to: v.isoDate(q.to, 'to')
  });

  ctx.route('GET', '/scans', {}, async ({ query }) => {
    const f = filterOf(query);
    const limit = v.int(query.limit, 'limit', { min: 1, max: 200, def: 25 });
    const offset = v.int(query.offset, 'offset', { min: 0, def: 0 });
    const [items, total] = await Promise.all([db.listScans({ ...f, limit, offset }), db.countScans(f)]);
    return { items, total, limit, offset };
  });

  ctx.route('GET', '/directories/:dirId/scans', {}, async ({ params, query }) => {
    await ctx.requireDir(params.dirId);
    const f = { ...filterOf(query), dirId: params.dirId };
    const limit = v.int(query.limit, 'limit', { min: 1, max: 200, def: 50 });
    const offset = v.int(query.offset, 'offset', { min: 0, def: 0 });
    return { items: await db.listScans({ ...f, limit, offset }), total: await db.countScans(f), limit, offset };
  });

  ctx.route('POST', '/directories/:dirId/scans', { roles: ['ADMIN'] }, async ({ params, user }) => {
    const dir = await ctx.requireDir(params.dirId);
    if (!dir.activeBaselineVersion) throw conflict('This directory has no approved baseline yet. An auditor must approve one before scans are meaningful.');
    const job = jobs.start('scan.run', { dirId: dir.dirId, requestedBy: user.username }, async (step) => {
      step('Scanning and hashing files');
      const r = await daemon.runScan(dir.dirId);
      if (r.status === 'SKIPPED_IN_PROGRESS') throw Object.assign(new Error('A scan of this directory is already running'), { code: 'SKIPPED_IN_PROGRESS', status: 409 });
      if (r.verdict === 'INCOMPLETE') return { scanId: r.scanId, verdict: 'INCOMPLETE', unreadable: (r.readErrors || []).length, note: 'Some files could not be read. Nothing was written to the ledger.' };
      step('Syncing the read model');
      if (r.scanId) {
        await projector.refreshScan(r.scanId, r.txId || null);
        if (r.incidentId) await projector.refreshIncident(r.incidentId);
      }
      return { scanId: r.scanId, verdict: r.verdict, incidentId: r.incidentId || null, txId: r.txId || null, fabricStatus: r.fabricStatus };
    });
    return accepted({ jobId: job.jobId, status: job.status, dirId: dir.dirId });
  });

  ctx.route('GET', '/scans/:scanId', {}, async ({ params, query }) => {
    const scan = await requireScan(params.scanId);
    const type = v.enumOf(query.type, 'type', ['MODIFIED', 'TIMESTOMPED', 'ADDED', 'DELETED']);
    const limit = v.int(query.pageSize, 'pageSize', { min: 1, max: 500, def: 100 });
    const page = v.int(query.page, 'page', { min: 0, def: 0 });
    const [findings, totalFindings, baseline, dir, incident] = await Promise.all([
      db.getFindings(scan.scanId, { type, limit, offset: page * limit }),
      db.countFindings(scan.scanId, type),
      db.getBaseline(scan.dirId, scan.baselineVersion),
      db.getDirectory(scan.dirId),
      scan.incidentId ? db.getIncident(scan.incidentId) : null
    ]);
    return { ...scan, directory: dir && { dirId: dir.dirId, name: dir.name, path: dir.path }, baseline: baseline && { version: baseline.version, status: baseline.status, ftHash: baseline.ftHash, mtHash: baseline.mtHash }, incident, page, pageSize: limit, totalFindings, findings };
  });

  ctx.route('GET', '/scans/:scanId/diff', {}, async ({ params }) => {
    const scan = await requireScan(params.scanId);
    const baseline = await db.getBaseline(scan.dirId, scan.baselineVersion);
    if (!baseline) throw notFound('The baseline used by this scan is not in the read model');
    const entries = await ctx.loadBaselineEntries(scan.dirId, scan.baselineVersion, baseline.chunkCount);
    const findings = await db.getFindings(scan.scanId, { limit: 100000 });
    const dir = await db.getDirectory(scan.dirId);
    return { scanId: scan.scanId, root: buildDiffTree(entries, findings, dir ? dir.path : '/'), summary: scan.summary };
  });

  ctx.route('GET', '/reports/scans/:scanId', {}, async ({ params, query, res, user }) => {
    const scan = await requireScan(params.scanId);
    const format = v.enumOf(query.format, 'format', ['pdf', 'csv'], false);
    const findings = await db.getFindings(scan.scanId, { limit: 100000 });
    if (format === 'csv') {
      sendBuffer(res, 200, Buffer.from(scanCsv(scan, findings), 'utf8'), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${scan.scanId}.csv"` });
      return RAW;
    }
    const pdf = scanPdf({
      scan, findings, baseline: await db.getBaseline(scan.dirId, scan.baselineVersion), directory: await db.getDirectory(scan.dirId),
      incident: scan.incidentId ? await db.getIncident(scan.incidentId) : null, generatedBy: `${user.username} (${user.role})`
    });
    sendBuffer(res, 200, pdf, { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${scan.scanId}.pdf"` });
    return RAW;
  });

  ctx.route('GET', '/jobs/:jobId', {}, async ({ params }) => {
    const j = jobs.get(params.jobId);
    if (!j) throw notFound('Job not found (jobs are kept in memory for the most recent 200 runs)');
    return j;
  });
};
