'use strict';
/** Sinh dữ liệu mẫu docs/examples/*.json từ chính bản tham chiếu băm => hash trong ví dụ là hash THẬT. */
const fs = require('fs'), os = require('os'), path = require('path');
const { scanDir, computeRoots, classify } = require('./hash-reference');
const out = path.join(__dirname, '..', 'docs', 'examples');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ex-'));
const T0 = 1700000000;
const put = (rel, c, t = T0) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); fs.utimesSync(f, t, t); return f; };
const w = (n, o) => fs.writeFileSync(path.join(out, n), JSON.stringify(o, null, 2) + '\n');

const admin = { mspId: 'Org1MSP', enrollmentId: 'admin-hang', role: 'admin' };
const auditor = { mspId: 'Org2MSP', enrollmentId: 'auditor-lan', role: 'auditor' };
const scanner = { mspId: 'Org1MSP', enrollmentId: 'scanner', role: 'scanner' };

(async () => {
  put('ledger/2026-q1.csv', 'id,amount\n1,100\n2,250\n'); put('ledger/2026-q2.csv', 'id,amount\n3,75\n');
  put('invoices/INV-001.txt', 'Invoice 001: 1200 USD\n'); put('readme.txt', 'Ho so ke toan mau\n');
  const base = await scanDir(root), r = computeRoots(base);
  const dirId = 'DIR-0001';

  w('directory.json', { docType: 'directory', dirId, name: 'Hồ sơ kế toán 2026', path: '/data/accounting', scanCron: '*/5 * * * *', enabled: true, excludePatterns: ['*.tmp', '~$*'], activeBaselineVersion: 1, latestBaselineVersion: 1, createdBy: admin, createdAt: '2026-12-05T01:00:00.000Z', updatedAt: '2026-12-05T01:10:00.000Z' });
  w('baseline.json', { docType: 'baseline', dirId, version: 1, status: 'APPROVED', ftHash: r.ftHash, mtHash: r.mtHash, fileCount: base.length, totalBytes: base.reduce((s, e) => s + e.size, 0), chunkSize: 200, chunkCount: 1, proposedBy: admin, proposedAt: '2026-12-05T01:05:00.000Z', decidedBy: auditor, decidedAt: '2026-12-05T01:10:00.000Z', decisionNote: 'Đã đối chiếu thư mục với bản gốc giấy' });
  w('baseline-chunk.json', { docType: 'baselineChunk', dirId, version: 1, chunkNo: 0, entries: base });

  // Kịch bản tấn công: sửa nội dung + lùi mtime về cũ, xóa 1 tệp, chèn 1 tệp lạ
  put('ledger/2026-q1.csv', 'id,amount\n1,100\n2,999\n', T0);
  fs.unlinkSync(path.join(root, 'invoices/INV-001.txt')); put('ledger/backdoor.txt', 'x', T0 + 10);
  const cur = await scanDir(root), cr = computeRoots(cur), c = classify(base, cur);
  const scanId = 'SCAN-DIR-0001-20261205011500', incidentId = 'INC-' + scanId;
  w('scan-result.json', { docType: 'scanResult', scanId, dirId, baselineVersion: 1, startedAt: '2026-12-05T01:15:00.000Z', finishedAt: '2026-12-05T01:15:01.200Z', durationMs: 1200, filesScanned: cur.length, ftHash: cr.ftHash, mtHash: cr.mtHash, verdict: 'TAMPERED', summary: c.summary, findingsChunkCount: 1, scannerId: scanner.enrollmentId, incidentId });
  w('scan-findings-chunk.json', { docType: 'scanFindings', scanId, chunkNo: 0, findings: c.findings });
  const sev = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
  w('incident.json', { docType: 'incident', incidentId, scanId, dirId, severity: c.findings.map(f => f.severity).sort((a, b) => sev.indexOf(b) - sev.indexOf(a))[0], status: 'OPEN', findingCount: c.findings.length, openedAt: '2026-12-05T01:15:01.500Z', ackBy: null, ackAt: null, resolvedBy: null, resolvedAt: null, resolutionNote: null, closedBy: null, closedAt: null, closeNote: null });
  console.log('Đã sinh ví dụ:', fs.readdirSync(out).join(', '));
})();
