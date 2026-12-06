'use strict';
const { sendBuffer } = require('../lib/http');
const v = require('../lib/validate');
const { unauthorized } = require('../lib/errors');

module.exports = (ctx) => {
  const { db, hub, ledger, daemon, projector, notifier, cfg, RAW } = ctx;

  ctx.route('GET', '/health', { public: true }, async () => {
    const [l, d] = await Promise.all([ledger.health(), daemon.health()]);
    let dbOk = true;
    try { await db.countUsers(); } catch { dbOk = false; }
    // The read model keeps serving while Fabric or the daemon is down, so only a database outage is a full DOWN
    const status = !dbOk ? 'DOWN' : l.ok && d.status !== 'DOWN' ? 'UP' : 'DEGRADED';
    return { status, ledger: l.status, ledgerMode: l.mode, database: dbOk ? 'UP' : 'DOWN', daemon: d.status || d.daemon, sseClients: hub.size(), time: new Date().toISOString() };
  });

  ctx.route('GET', '/events', { queryToken: true }, async ({ req, res, user }) => {
    hub.add(req, res, user);
    return RAW;
  });

  ctx.route('GET', '/dashboard', {}, async () => {
    const dirs = await Promise.all((await db.listDirectories()).map(ctx.decorateDirectory));
    const day = (offset) => { const d = new Date(); d.setUTCHours(0, 0, 0, 0); d.setUTCDate(d.getUTCDate() - offset); return d; };
    const series = [];
    for (let i = 6; i >= 0; i--) {
      const from = day(i).toISOString(), to = new Date(day(i).getTime() + 86400000 - 1).toISOString();
      series.push({ date: from.slice(0, 10), clean: await db.countScans({ verdict: 'CLEAN', from, to }), tampered: await db.countScans({ verdict: 'TAMPERED', from, to }) });
    }
    const counts = await db.incidentCounts();
    const pending = await db.listBaselinesByStatus('PROPOSED');
    const incidents = await db.listIncidents({ limit: 5 });
    const events = (await db.listEvents({ limit: 8 }));
    const { Projector } = require('../services/projector');
    return {
      kpis: {
        directories: dirs.length, activeDirectories: dirs.filter((d) => d.enabled).length,
        scansToday: series[6].clean + series[6].tampered,
        openIncidents: counts.OPEN + counts.ACKNOWLEDGED + counts.RESOLVED, incidentCounts: counts,
        pendingBaselines: pending.length
      },
      directories: dirs, series, incidents,
      activity: events.map((e) => ({ ...e, function: Projector.functionOf(e) }))
    };
  });

  ctx.route('GET', '/admin/status', { roles: ['ADMIN'] }, async () => ({
    ledger: await ledger.health(), daemon: await daemon.health(), notifications: notifier.status(),
    projector: { lastEventAt: projector.lastEventAt, lastError: projector.lastError }, sseClients: hub.size(), mode: cfg.ledgerMode, database: ctx.db.c.dialect
  }));

  ctx.route('POST', '/admin/resync', { roles: ['ADMIN'] }, async () => projector.resync());

  ctx.route('POST', '/admin/daemon/sync', { roles: ['ADMIN'] }, async () => daemon.sync());
};
