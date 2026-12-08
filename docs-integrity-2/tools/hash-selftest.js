'use strict';
/** Kiểm thử đặc tả băm: tạo thư mục mẫu cố định -> so với test vector -> mô phỏng 5 trạng thái. */
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { scanDir, computeRoots, classify, H } = require('./hash-reference');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-'));
const T0 = 1700000000; // mtime cố định (giây) để kết quả tái lập
const put = (rel, content, t = T0) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, content); fs.utimesSync(f, t, t); return f; };
put('ledger/2026-q1.csv', 'id,amount\n1,100\n2,250\n');
put('ledger/2026-q2.csv', 'id,amount\n3,75\n');
put('invoices/INV-001.txt', 'Invoice 001: 1200 USD\n');
put('readme.txt', 'Ho so ke toan mau\n');

(async () => {
  const base = await scanDir(root);
  const r0 = computeRoots(base);
  let pass = 0; const ok = (name, cond) => { assert(cond, name); console.log('[PASS]', name); pass++; };

  ok('Quét ra đúng 4 tệp, sắp xếp ổn định', base.length === 4 && base[0].path === 'invoices/INV-001.txt');
  ok('Tái lập: quét lại không đổi => cùng FTH/MTH', JSON.stringify(computeRoots(await scanDir(root))) === JSON.stringify(r0));
  ok('Hash không phụ thuộc thứ tự entries', JSON.stringify(computeRoots([...base].reverse())) === JSON.stringify(r0));

  // Test vector cố định (nội dung + mtime cố định => hash cố định trên mọi máy)
  const TV = { ftHash: process.env.TV_FTH || '5d69157af15ee9c20c473892c95d0fee41915c71f363ca0113c2ed43c5d44d0b', mtHash: process.env.TV_MTH || '7f137e3040df9cdf32d76f709367fa08d42a8e7d4cb476fc3687c983a20f117e' };
  console.log('FTH =', r0.ftHash, '\nMTH =', r0.mtHash);
  if (TV.ftHash) { ok('Khớp test vector FTH', TV.ftHash === r0.ftHash); ok('Khớp test vector MTH', TV.mtHash === r0.mtHash); }

  // 1) UNCHANGED
  let c = classify(base, await scanDir(root));
  ok('UNCHANGED: không có finding, unchanged=4', c.findings.length === 0 && c.summary.unchanged === 4);

  // 2) MODIFIED (sửa 1 byte, mtime đổi tự nhiên)
  const f1 = put('ledger/2026-q1.csv', 'id,amount\n1,100\n2,251\n', T0 + 500);
  let cur = await scanDir(root); c = classify(base, cur);
  ok('MODIFIED: sửa 1 ký tự bị phát hiện, FTH gốc đổi', c.summary.modified === 1 && c.findings[0].mtimeForged === false && computeRoots(cur).ftHash !== r0.ftHash);

  // 3) MODIFIED + mtime giả mạo (sửa nội dung rồi lùi mtime về cũ) => CRITICAL
  fs.utimesSync(f1, T0, T0); cur = await scanDir(root); c = classify(base, cur);
  ok('Timestomp kinh điển: nội dung đổi + mtime lùi về cũ => MODIFIED/CRITICAL/mtimeForged', c.findings[0].type === 'MODIFIED' && c.findings[0].mtimeForged && c.findings[0].severity === 'CRITICAL');
  ok('...và MTH gốc KHÔNG đổi (mtime-only monitor sẽ bị qua mặt) nhưng FTH đổi', computeRoots(cur).mtHash === r0.mtHash && computeRoots(cur).ftHash !== r0.ftHash);
  put('ledger/2026-q1.csv', 'id,amount\n1,100\n2,250\n', T0); // khôi phục

  // 4) TIMESTOMPED (nội dung y nguyên, chỉ mtime bị lùi)
  fs.utimesSync(path.join(root, 'readme.txt'), T0 - 86400, T0 - 86400);
  c = classify(base, await scanDir(root));
  ok('TIMESTOMPED: nội dung giữ nguyên, mtime lùi => HIGH/BACKWARD', c.summary.timestomped === 1 && c.findings[0].severity === 'HIGH' && c.findings[0].mtimeDirection === 'BACKWARD');
  fs.utimesSync(path.join(root, 'readme.txt'), T0, T0);

  // 5) ADDED + 6) DELETED
  put('ledger/lạ.txt', 'tep la');          // tên Unicode để thử chuẩn hóa NFC
  fs.unlinkSync(path.join(root, 'invoices/INV-001.txt'));
  c = classify(base, await scanDir(root));
  ok('ADDED + DELETED được phân loại đúng', c.summary.added === 1 && c.summary.deleted === 1);

  console.log(`\n${pass} kiểm thử đạt.`);
})().catch((e) => { console.error('[FAIL]', e.message); process.exit(1); });
