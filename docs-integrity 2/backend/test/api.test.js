'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { bootStack, T0 } = require('./helpers');

test('end-to-end: directory -> baseline (two-person rule) -> clean scan -> tamper -> incident -> close -> report -> attestation', async (t) => {
  const s = await bootStack();
  t.after(() => s.close());
  const { call, admin, auditor, waitJob, eventually, makeDocs, db } = s;
  const A = admin.token, U = auditor.token;
  const docs = makeDocs();

  // ---- auth & RBAC
  assert.equal((await call('GET', '/directories')).status, 401);
  assert.equal((await call('POST', '/auth/login', { body: { username: 'hang.nt', password: 'wrong' } })).status, 401);
  assert.equal((await call('POST', '/directories', { token: U, body: { name: 'x', path: docs.root, scanCron: '*/5 * * * *' } })).status, 403, 'auditor cannot create directories');

  // ---- create directory (validated, signed by the admin identity, mirrored in the DB)
  assert.equal((await call('POST', '/directories', { token: A, body: { name: 'Bad', path: 'relative/path', scanCron: '*/5 * * * *' } })).status, 400);
  assert.equal((await call('POST', '/directories', { token: A, body: { name: 'Bad', path: docs.root, scanCron: 'nope' } })).status, 400);
  const dirRes = await call('POST', '/directories', { token: A, body: { name: 'Accounting records 2026', path: docs.root, scanCron: '*/5 * * * *', excludePatterns: ['*.tmp'] } });
  assert.equal(dirRes.status, 201, JSON.stringify(dirRes.data));
  const dirId = dirRes.data.dirId;
  assert.equal(dirId, 'DIR-0001');
  assert.equal(dirRes.data.integrity, 'NO_BASELINE');

  // cannot scan before a baseline is approved
  assert.equal((await call('POST', `/directories/${dirId}/scans`, { token: A })).status, 409);

  // ---- propose baseline (async job through the real daemon code) and the two-person rule
  const prop = await call('POST', `/directories/${dirId}/baselines`, { token: A, body: {} });
  assert.equal(prop.status, 202);
  const job = await waitJob(prop.data.jobId, A);
  assert.equal(job.status, 'DONE', JSON.stringify(job));
  assert.equal(job.result.version, 1);
  assert.equal(job.result.fileCount, 4);

  // a second proposal is refused while v1 waits for a decision
  assert.equal((await call('POST', `/directories/${dirId}/baselines`, { token: A, body: {} })).status, 409);

  const pending = await call('GET', '/baselines/pending', { token: U });
  assert.equal(pending.data.items.length, 1);
  assert.equal(pending.data.items[0].status, 'PROPOSED');

  // admin must not approve (API layer) ...
  assert.equal((await call('POST', `/directories/${dirId}/baselines/1/approve`, { token: A, body: {} })).status, 403);
  // ... and even if the API layer were bypassed, the CHAINCODE refuses (admin identity, direct ledger call)
  await assert.rejects(() => s.ledger.submit('admin', 'approveBaseline', [dirId, 1, '']), /FORBIDDEN_ROLE/);
  // an auditor-role identity from the proposer's own org is refused by the two-person rule
  const { MockLedger } = require('../src/ledger/mock');
  s.ledger.identities.rogue = { mspId: 'Org1MSP', enrollmentId: 'rogue-auditor', role: 'auditor' };
  await assert.rejects(() => s.ledger.submit('rogue', 'approveBaseline', [dirId, 1, '']), /FORBIDDEN_SAME_ORG/);

  const rejectNoNote = await call('POST', `/directories/${dirId}/baselines/1/reject`, { token: U, body: {} });
  assert.equal(rejectNoNote.status, 400);

  const approve = await call('POST', `/directories/${dirId}/baselines/1/approve`, { token: U, body: { note: 'Checked against the paper originals' } });
  assert.equal(approve.status, 200, JSON.stringify(approve.data));
  assert.equal(approve.data.status, 'APPROVED');
  assert.ok(approve.data.txId && approve.data.blockNumber >= 3);
  assert.equal((await call('GET', `/directories/${dirId}`, { token: A })).data.activeBaselineVersion, 1);

  // ---- clean scan
  const scan1 = await call('POST', `/directories/${dirId}/scans`, { token: A });
  assert.equal(scan1.status, 202);
  const j1 = await waitJob(scan1.data.jobId, A);
  assert.equal(j1.status, 'DONE', JSON.stringify(j1));
  assert.equal(j1.result.verdict, 'CLEAN');
  const clean = await call('GET', `/scans/${j1.result.scanId}`, { token: U });
  assert.equal(clean.data.verdict, 'CLEAN');
  assert.equal(clean.data.summary.unchanged, 4);
  assert.equal(clean.data.totalFindings, 0);

  // ---- attestation (answered from the ledger) for the genuine hash, then for a tampered one
  const good = await call('GET', `/attestations/${dirId}`, { token: U });
  assert.equal(good.data.verified, true);
  assert.equal(good.data.baselineVersion, 1);
  assert.ok(good.data.approvalTxId);
  const bad = await call('GET', `/attestations/${dirId}?ftHash=${'a'.repeat(64)}`, { token: U });
  assert.equal(bad.data.verified, false);
  assert.equal(typeof bad.data.firstDifference, 'number');
  assert.equal((await call('GET', `/attestations/${dirId}?ftHash=zzz`, { token: U })).status, 400);

  // ---- attack: forge content then roll the mtime back (classic timestomp), delete a file, drop a backdoor
  docs.put('ledger/2026-q1.csv', 'id,amount\n1,100\n2,999\n', T0);
  docs.rm('invoices/INV-001.txt');
  docs.put('ledger/backdoor.txt', 'x', T0 + 10);
  const scan2 = await call('POST', `/directories/${dirId}/scans`, { token: A });
  const j2 = await waitJob(scan2.data.jobId, A);
  assert.equal(j2.status, 'DONE', JSON.stringify(j2));
  assert.equal(j2.result.verdict, 'TAMPERED');
  assert.ok(j2.result.incidentId);

  const tam = await call('GET', `/scans/${j2.result.scanId}`, { token: U });
  assert.equal(tam.data.totalFindings, 3);
  const byType = Object.fromEntries(tam.data.findings.map((f) => [f.type, f]));
  assert.equal(byType.MODIFIED.severity, 'CRITICAL');
  assert.equal(byType.MODIFIED.mtimeForged, true, 'timestomp detected: content changed while mtime stayed the same');
  assert.ok(byType.ADDED && byType.DELETED);
  assert.notEqual(tam.data.ftHash, tam.data.baseline.ftHash);

  // Diff Viewer tree
  const diff = await call('GET', `/scans/${j2.result.scanId}/diff`, { token: U });
  assert.equal(diff.data.root.state, 'DELETED');
  const ledgerDir = diff.data.root.children.find((c) => c.name === 'ledger');
  assert.equal(ledgerDir.state, 'MODIFIED');
  assert.equal(ledgerDir.children.find((c) => c.name === 'backdoor.txt').state, 'ADDED');
  assert.equal(ledgerDir.children.find((c) => c.name === '2026-q2.csv').state, 'UNCHANGED');

  // attestation of the tampered directory fails against the ledger
  const bad2 = await call('GET', `/attestations/${dirId}`, { token: U });
  assert.equal(bad2.data.verified, false);

  // ---- incident lifecycle with role separation
  const incId = j2.result.incidentId;
  const inc = await call('GET', `/incidents/${incId}`, { token: A });
  assert.equal(inc.data.status, 'OPEN');
  assert.equal(inc.data.severity, 'CRITICAL');
  assert.equal(inc.data.findings.length, 3);
  assert.equal((await call('GET', '/incidents?status=OPEN', { token: U })).data.items.length, 1);
  assert.equal((await call('POST', `/incidents/${incId}/acknowledge`, { token: U })).status, 403);
  assert.equal((await call('POST', `/incidents/${incId}/resolve`, { token: A, body: { note: 'too early' } })).status, 409, 'cannot resolve before acknowledging');
  assert.equal((await call('POST', `/incidents/${incId}/acknowledge`, { token: A })).data.status, 'ACKNOWLEDGED');
  assert.equal((await call('POST', `/incidents/${incId}/resolve`, { token: A, body: {} })).status, 400, 'resolution note is mandatory');
  assert.equal((await call('POST', `/incidents/${incId}/resolve`, { token: A, body: { note: 'Restored from backup and rotated credentials' } })).data.status, 'RESOLVED');
  assert.equal((await call('POST', `/incidents/${incId}/close`, { token: A })).status, 403, 'the admin cannot close their own incident');
  const closed = await call('POST', `/incidents/${incId}/close`, { token: U, body: { note: 'Verified' } });
  assert.equal(closed.data.status, 'CLOSED', JSON.stringify(closed.data));
  const incAfter = await call('GET', `/incidents/${incId}`, { token: U });
  assert.ok(incAfter.data.timeline.length >= 3);

  // ---- reports
  const pdf = await call('GET', `/reports/scans/${j2.result.scanId}?format=pdf`, { token: U, raw: true });
  assert.equal(pdf.status, 200);
  const pdfBuf = Buffer.from(await pdf.arrayBuffer());
  assert.equal(pdfBuf.subarray(0, 5).toString(), '%PDF-');
  const csv = await (await call('GET', `/reports/scans/${j2.result.scanId}?format=csv`, { token: U, raw: true })).text();
  assert.ok(csv.includes('ledger/2026-q1.csv') && csv.includes('MODIFIED'));

  // ---- ledger explorer
  const summary = await call('GET', '/ledger/summary', { token: A });
  assert.ok(summary.data.height > 10);
  const blocks = await call('GET', '/ledger/blocks?limit=5', { token: A });
  assert.equal(blocks.data.items.length, 5);
  assert.ok(blocks.data.items[0].number > blocks.data.items[1].number);
  const aprEv = (await db.listEvents({ key: `base~${dirId}~1` })).find((e) => e.eventName === 'BaselineApproved');
  const txd = await call('GET', `/ledger/transactions/${aprEv.txId}`, { token: A });
  assert.equal(txd.data.function, 'approveBaseline');
  assert.equal(txd.data.appUser, 'lananh.pt', 'the application user behind each ledger transaction is recorded');
  const hist = await call('GET', `/ledger/history/${encodeURIComponent(`base~${dirId}~1`)}`, { token: A });
  assert.deepEqual(hist.data.items.map((h) => h.status), ['DRAFT', 'PROPOSED', 'APPROVED']);

  // ---- dashboard
  const dash = await call('GET', '/dashboard', { token: A });
  assert.equal(dash.data.kpis.directories, 1);
  assert.equal(dash.data.kpis.scansToday, 2);
  assert.equal(dash.data.directories[0].integrity, 'TAMPERED');
  assert.equal(dash.data.series.length, 7);
});

test('self-healing: the read model is rebuilt from the ledger after the database is wiped or tampered with', async (t) => {
  const s = await bootStack();
  t.after(() => s.close());
  const { call, admin, auditor, waitJob, makeDocs, db } = s;
  const docs = makeDocs();
  const d = await call('POST', '/directories', { token: admin.token, body: { name: 'Docs', path: docs.root, scanCron: '*/5 * * * *' } });
  const dirId = d.data.dirId;
  await waitJob((await call('POST', `/directories/${dirId}/baselines`, { token: admin.token, body: {} })).data.jobId, admin.token);
  await call('POST', `/directories/${dirId}/baselines/1/approve`, { token: auditor.token, body: {} });
  docs.put('readme.txt', 'forged\n', T0 + 99);
  const r = await waitJob((await call('POST', `/directories/${dirId}/scans`, { token: admin.token })).data.jobId, admin.token);
  assert.equal(r.result.verdict, 'TAMPERED');

  // An attacker silently edits the database: the scan record claims CLEAN and the incident is deleted
  await db.q("UPDATE scan_runs SET verdict = 'CLEAN'");
  await db.q('DELETE FROM incidents');
  await db.q('DELETE FROM scan_findings');
  assert.equal((await call('GET', `/scans/${r.result.scanId}`, { token: auditor.token })).data.verdict, 'CLEAN');

  assert.equal((await call('POST', '/admin/resync', { token: auditor.token })).status, 403);
  const re = await call('POST', '/admin/resync', { token: admin.token });
  assert.equal(re.status, 200, JSON.stringify(re.data));
  const back = await call('GET', `/scans/${r.result.scanId}`, { token: auditor.token });
  assert.equal(back.data.verdict, 'TAMPERED', 'the ledger overrides the tampered database');
  assert.equal(back.data.totalFindings, 1);
  assert.equal((await call('GET', '/incidents', { token: auditor.token })).data.items.length, 1);
  assert.ok((await call('GET', `/directories/${dirId}/baselines`, { token: auditor.token })).data.items[0].txId, 'baseline tx ids are restored too');
});
