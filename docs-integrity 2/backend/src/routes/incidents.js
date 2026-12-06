'use strict';
const { notFound, bad, conflict } = require('../lib/errors');
const v = require('../lib/validate');

module.exports = (ctx) => {
  const { db, projector } = ctx;
  const STATUSES = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'CLOSED'];

  async function requireIncident(id) {
    v.incidentId(id);
    const i = await db.getIncident(id);
    if (!i) throw notFound(`Incident ${id} not found`);
    return i;
  }

  ctx.route('GET', '/incidents', {}, async ({ query }) => {
    const status = v.enumOf(query.status, 'status', STATUSES);
    const severity = v.enumOf(query.severity, 'severity', ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
    const dirId = query.dirId ? v.dirId(query.dirId) : undefined;
    return { items: await db.listIncidents({ status, severity, dirId }), counts: await db.incidentCounts() };
  });

  ctx.route('GET', '/incidents/:incidentId', {}, async ({ params }) => {
    const inc = await requireIncident(params.incidentId);
    const findings = await db.getFindings(inc.scanId, { limit: 500 });
    const events = (await db.listEvents({ key: `inc~${inc.incidentId}`, limit: 50 })).reverse();
    const scan = await db.getScan(inc.scanId);
    const openEvents = await db.listEvents({ key: `scan~${inc.dirId}~${inc.scanId}`, limit: 5 });
    return {
      ...inc, scan: scan && { scanId: scan.scanId, startedAt: scan.startedAt, verdict: scan.verdict, baselineVersion: scan.baselineVersion }, findings,
      timeline: [...openEvents.reverse(), ...events].map((e) => ({ event: e.eventName, status: e.payload && e.payload.status, at: e.txTimestamp, actor: e.actor, appUser: e.appUser, txId: e.txId, blockNumber: e.blockNumber }))
    };
  });

  async function transition({ id, fn, role, from, to, needsNote, user, body }) {
    const inc = await requireIncident(id);
    if (inc.status !== from) throw conflict(`Incident is ${inc.status}; this action requires status ${from}`);
    const args = [id];
    if (needsNote !== undefined) {
      const note = body.note === undefined ? '' : v.str(body.note, 'note', { max: 2000, optional: true }) || '';
      if (needsNote && !note) throw bad('A note is required for this action');
      args.push(note);
    }
    const out = await ctx.submit(role, user, fn, args);
    await db.upsertIncident(out.result);
    projector.hub.broadcast('incident.updated', { incidentId: id, status: to, actor: out.result[to === 'ACKNOWLEDGED' ? 'ackBy' : to === 'RESOLVED' ? 'resolvedBy' : 'closedBy'] });
    return { ...(await db.getIncident(id)), txId: out.txId, blockNumber: out.blockNumber };
  }

  ctx.route('POST', '/incidents/:incidentId/acknowledge', { roles: ['ADMIN'] }, ({ params, user, body }) =>
    transition({ id: params.incidentId, fn: 'acknowledgeIncident', role: 'admin', from: 'OPEN', to: 'ACKNOWLEDGED', user, body }));
  ctx.route('POST', '/incidents/:incidentId/resolve', { roles: ['ADMIN'] }, ({ params, user, body }) =>
    transition({ id: params.incidentId, fn: 'resolveIncident', role: 'admin', from: 'ACKNOWLEDGED', to: 'RESOLVED', needsNote: true, user, body }));
  ctx.route('POST', '/incidents/:incidentId/close', { roles: ['AUDITOR'] }, ({ params, user, body }) =>
    transition({ id: params.incidentId, fn: 'closeIncident', role: 'auditor', from: 'RESOLVED', to: 'CLOSED', needsNote: false, user, body }));
};
