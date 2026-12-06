'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { bootStack, T0 } = require('./helpers');
const { signJwt } = require('../src/lib/jwt');
const { Notifier } = require('../src/services/notifier');

test('authentication, validation, user management and CORS', async (t) => {
  const s = await bootStack({ allowedRoots: ['/tmp'] });
  t.after(() => s.close());
  const { call, admin, auditor, cfg } = s;

  // forged / expired / alg=none tokens
  assert.equal((await call('GET', '/auth/me', { token: signJwt({ sub: admin.user.id }, 'wrong-secret'.repeat(4), 60) })).status, 401);
  assert.equal((await call('GET', '/auth/me', { token: signJwt({ sub: admin.user.id }, cfg.jwtSecret, -10) })).status, 401);
  const none = Buffer.from('{"alg":"none"}').toString('base64url') + '.' + Buffer.from(`{"sub":${admin.user.id},"exp":9999999999}`).toString('base64url') + '.';
  assert.equal((await call('GET', '/auth/me', { token: none })).status, 401);
  assert.equal((await call('GET', '/auth/me', { token: admin.token })).data.role, 'ADMIN');

  // no secrets in responses
  const me = JSON.stringify((await call('GET', '/users', { token: admin.token })).data);
  assert.ok(!/passwordHash|password_hash|scrypt\$|mnemonic|privateKey/i.test(me));

  // login throttling after 5 failures
  for (let i = 0; i < 5; i++) await call('POST', '/auth/login', { body: { username: 'lananh.pt', password: 'bad-' + i } });
  assert.equal((await call('POST', '/auth/login', { body: { username: 'lananh.pt', password: 'Auditor@2026' } })).status, 429);

  // user management rules
  assert.equal((await call('GET', '/users', { token: auditor.token })).status, 403);
  assert.equal((await call('POST', '/users', { token: admin.token, body: { username: 'minh', password: 'short', fullName: 'Minh', role: 'ADMIN' } })).status, 400);
  const mk = await call('POST', '/users', { token: admin.token, body: { username: 'minh.tq', password: 'Strong#2026', fullName: 'Minh Tran', role: 'AUDITOR' } });
  assert.equal(mk.status, 201);
  assert.equal((await call('POST', '/users', { token: admin.token, body: { username: 'minh.tq', password: 'Strong#2026', fullName: 'x', role: 'AUDITOR' } })).status, 409);
  assert.equal((await call('PATCH', `/users/${admin.user.id}`, { token: admin.token, body: { active: false } })).status, 409, 'cannot lock yourself out');
  // locking a user takes effect immediately even with a still-valid token
  const minh = (await call('POST', '/auth/login', { body: { username: 'minh.tq', password: 'Strong#2026' } })).data;
  assert.equal((await call('GET', '/auth/me', { token: minh.token })).status, 200);
  await call('PATCH', `/users/${mk.data.id}`, { token: admin.token, body: { active: false } });
  assert.equal((await call('GET', '/auth/me', { token: minh.token })).status, 401);

  // input validation / injection-ish payloads
  const bad = (body) => call('POST', '/directories', { token: admin.token, body });
  assert.equal((await bad({ name: '', path: '/tmp/x', scanCron: '*/5 * * * *' })).status, 400);
  assert.equal((await bad({ name: 'x', path: '/tmp/../etc', scanCron: '*/5 * * * *' })).status, 400);
  assert.equal((await bad({ name: 'x', path: '/etc', scanCron: '*/5 * * * *' })).status, 400, 'outside ALLOWED_ROOTS');
  assert.equal((await bad({ name: 'x', path: '/tmp/ok', scanCron: '*/5 * * * *', excludePatterns: 'nope' })).status, 400);
  assert.equal((await call('GET', '/directories/DIR-1;DROP')).status, 401);
  assert.equal((await call('GET', '/directories/..%2f..%2fetc', { token: admin.token })).status, 400);
  assert.equal((await call('GET', '/scans?verdict=EVIL', { token: admin.token })).status, 400);
  const raw = await fetch(s.base + '/directories', { method: 'POST', headers: { Authorization: `Bearer ${admin.token}`, 'Content-Type': 'application/json' }, body: '{not json' });
  assert.equal(raw.status, 400);

  // CORS: only the trusted origin is echoed
  const ok = await fetch(s.base + '/health', { headers: { Origin: 'http://localhost:5173' } });
  assert.equal(ok.headers.get('access-control-allow-origin'), 'http://localhost:5173');
  const evil = await fetch(s.base + '/health', { headers: { Origin: 'https://evil.example' } });
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
  assert.equal(ok.headers.get('x-content-type-options'), 'nosniff');
});

test('real-time SSE alerts, Telegram notification and resilience to outages', async (t) => {
  const sent = [];
  const s = await bootStack();
  t.after(() => s.close());
  const { call, admin, auditor, waitJob, eventually, makeDocs, app, cfg } = s;
  // enable Telegram with a fake transport
  app.notifier.cfg = { ...cfg, telegram: { token: 'TOKEN', chatId: '42' } };
  app.notifier.fetch = async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return { ok: true, status: 200 }; };

  // open an SSE stream (token in query string, as EventSource requires)
  const frames = [];
  const sse = await new Promise((resolve, reject) => {
    const addr = new URL(s.base);
    const req = http.get({ host: addr.hostname, port: addr.port, path: `/api/events?token=${admin.token}` }, (res) => {
      assert.equal(res.headers['content-type'].startsWith('text/event-stream'), true);
      res.setEncoding('utf8');
      res.on('data', (d) => frames.push(d));
      resolve(req);
    });
    req.on('error', reject);
  });
  t.after(() => sse.destroy());
  assert.equal((await call('GET', '/events?token=bad', { raw: true })).status, 401);

  const docs = makeDocs();
  const dirId = (await call('POST', '/directories', { token: admin.token, body: { name: 'Docs', path: docs.root, scanCron: '*/5 * * * *' } })).data.dirId;
  await waitJob((await call('POST', `/directories/${dirId}/baselines`, { token: admin.token, body: {} })).data.jobId, admin.token);
  await call('POST', `/directories/${dirId}/baselines/1/approve`, { token: auditor.token, body: {} });
  docs.rm('readme.txt');
  const r = await waitJob((await call('POST', `/directories/${dirId}/scans`, { token: admin.token })).data.jobId, admin.token);
  assert.equal(r.result.verdict, 'TAMPERED');

  const all = () => frames.join('');
  assert.ok(await eventually(() => /event: incident\.opened/.test(all())), 'incident.opened was pushed over SSE');
  assert.ok(/event: baseline\.proposed/.test(all()) && /event: baseline\.approved/.test(all()) && /event: scan\.completed/.test(all()));
  assert.ok(await eventually(() => sent.length >= 2), 'Telegram alerts for the proposed baseline and for the incident');
  assert.ok(sent.some((m) => /incident/i.test(m.body.text) && m.url.includes('TOKEN') && m.body.chat_id === '42'));

  // Fabric outage: the API answers 503 with an actionable message instead of hanging or crashing
  s.ledger.setAvailable(false);
  const outage = await call('PATCH', `/directories/${dirId}`, { token: admin.token, body: { enabled: false } });
  assert.equal(outage.status, 503);
  assert.equal(outage.data.code, 'FABRIC_UNAVAILABLE');
  assert.equal((await call('GET', '/health')).data.status, 'DEGRADED');
  s.ledger.setAvailable(true);
  assert.equal((await call('PATCH', `/directories/${dirId}`, { token: admin.token, body: { enabled: false } })).status, 200);
  // read model keeps serving while the ledger is down
  s.ledger.setAvailable(false);
  assert.equal((await call('GET', '/incidents', { token: auditor.token })).data.items.length, 1);
  s.ledger.setAvailable(true);
});

test('notifier formats alerts and counts failures without throwing', async () => {
  const n = new Notifier({ telegram: { token: 't', chatId: 'c' }, smtp: { host: '', to: '' } }, { log: { warn() {} }, fetchImpl: async () => ({ ok: false, status: 500 }) });
  await n.notify('IncidentOpened', { incidentId: 'INC-1', dirId: 'DIR-0001', severity: 'CRITICAL', findingCount: 3, scanId: 'S', txTimestamp: 'now' });
  assert.equal(n.status().sent.failed, 1);
  assert.match(n.format('IncidentOpened', { severity: 'CRITICAL', dirId: 'DIR-0001' }).subject, /CRITICAL incident/);
});
