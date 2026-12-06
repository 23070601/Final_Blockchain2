'use strict';
const { notFound, bad, conflict } = require('../lib/errors');
const { created } = require('../app');
const v = require('../lib/validate');

module.exports = (ctx) => {
  const { db, cfg, projector } = ctx;

  /** Directory with its latest scan verdict, used by the list and dashboard. */
  async function decorate(d) {
    const last = await db.latestScan(d.dirId);
    const baselines = await db.listBaselines(d.dirId);
    const pending = baselines.find((b) => b.status === 'PROPOSED' || b.status === 'DRAFT') || null;
    return {
      ...d,
      lastScan: last && { scanId: last.scanId, startedAt: last.startedAt, verdict: last.verdict, filesScanned: last.filesScanned, durationMs: last.durationMs, incidentId: last.incidentId },
      pendingBaselineVersion: pending ? pending.version : null,
      integrity: !d.activeBaselineVersion ? 'NO_BASELINE' : last ? (last.verdict === 'CLEAN' ? 'INTACT' : 'TAMPERED') : 'NOT_SCANNED'
    };
  }
  ctx.decorateDirectory = decorate;

  async function requireDir(id) {
    v.dirId(id);
    const d = await db.getDirectory(id);
    if (!d) throw notFound(`Directory ${id} not found`);
    return d;
  }
  ctx.requireDir = requireDir;

  ctx.route('GET', '/directories', {}, async ({ query }) => {
    let list = await db.listDirectories();
    const enabled = v.enumOf(query.enabled, 'enabled', ['true', 'false']);
    if (enabled) list = list.filter((d) => String(d.enabled) === enabled);
    return { items: await Promise.all(list.map(decorate)) };
  });

  ctx.route('GET', '/directories/:dirId', {}, async ({ params }) => decorate(await requireDir(params.dirId)));

  ctx.route('POST', '/directories', { roles: ['ADMIN'] }, async ({ body, user }) => {
    const name = v.str(body.name, 'name', { max: 100 });
    const dirPath = v.absolutePath(body.path, cfg.allowedRoots);
    const scanCron = v.cron(body.scanCron);
    const exclude = v.excludePatterns(body.excludePatterns) || [];
    const out = await ctx.submit('admin', user, 'createDirectory', [name, dirPath, scanCron, JSON.stringify(exclude)]);
    let dir = out.result;
    if (body.enabled === false) dir = (await ctx.submit('admin', user, 'updateDirectory', [dir.dirId, JSON.stringify({ enabled: false })])).result;
    await db.upsertDirectory(dir);
    return created(await decorate(await db.getDirectory(dir.dirId)));
  });

  ctx.route('PATCH', '/directories/:dirId', { roles: ['ADMIN'] }, async ({ params, body, user }) => {
    await requireDir(params.dirId);
    const patch = {};
    if (body.name !== undefined) patch.name = v.str(body.name, 'name', { max: 100 });
    if (body.scanCron !== undefined) patch.scanCron = v.cron(body.scanCron);
    if (body.excludePatterns !== undefined) patch.excludePatterns = v.excludePatterns(body.excludePatterns);
    if (body.enabled !== undefined) {
      if (typeof body.enabled !== 'boolean') throw bad('enabled must be a boolean');
      patch.enabled = body.enabled;
    }
    if (body.path !== undefined) throw conflict('The monitored path cannot be changed after creation. Create a new directory instead.');
    if (!Object.keys(patch).length) throw bad('Nothing to update');
    const out = await ctx.submit('admin', user, 'updateDirectory', [params.dirId, JSON.stringify(patch)]);
    await db.upsertDirectory(out.result);
    return decorate(await db.getDirectory(params.dirId));
  });
};
