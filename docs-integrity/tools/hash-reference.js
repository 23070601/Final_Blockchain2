'use strict';
/**
 * Bản cài đặt THAM CHIẾU của đặc tả băm (docs/hash-spec.md).
 * Daemon (W3.1) và Chaincode (W2.1) phải cho kết quả giống hệt các hàm ở đây.
 * Chỉ dùng module có sẵn của Node (fs, path, crypto) - không cần npm install.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const H = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

/** SHA-256 nội dung tệp theo luồng (không nạp cả tệp vào RAM). */
function hashFileStream(abs) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(abs).on('data', (d) => h.update(d)).on('error', reject).on('end', () => resolve(h.digest('hex')));
  });
}

/** MTH của một tệp = SHA256(path + "\n" + mtimeMs nguyên). */
const mthOf = (relPath, mtimeMs) => H(relPath + '\n' + String(Math.floor(mtimeMs)));

/** Quét đệ quy (không theo symlink) -> mảng entries đã sắp xếp theo path. */
async function scanDir(root, rel = '', out = []) {
  const items = fs.readdirSync(path.join(root, rel), { withFileTypes: true });
  for (const it of items) {
    const relPath = (rel ? rel + '/' : '') + it.name.normalize('NFC');
    if (it.isSymbolicLink()) continue;
    if (it.isDirectory()) { await scanDir(root, rel ? rel + '/' + it.name : it.name, out); continue; }
    if (!it.isFile()) continue;
    const abs = path.join(root, rel, it.name);
    const st = fs.statSync(abs);
    out.push({ path: relPath, sha256: await hashFileStream(abs), size: st.size, mtimeMs: Math.floor(st.mtimeMs), mth: mthOf(relPath, st.mtimeMs) });
  }
  return out.sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
}

/** Dựng cây Merkle từ entries (không cần đĩa) -> hash gốc. field = 'sha256' (FTH) hoặc 'mth' (MTH). */
function treeRoot(entries, field) {
  const root = { dirs: new Map(), files: new Map() };
  for (const e of entries) {
    const parts = e.path.split('/'); let n = root;
    for (const p of parts.slice(0, -1)) { if (!n.dirs.has(p)) n.dirs.set(p, { dirs: new Map(), files: new Map() }); n = n.dirs.get(p); }
    n.files.set(parts[parts.length - 1], e[field]);
  }
  const cmp = (a, b) => Buffer.compare(Buffer.from(a[1]), Buffer.from(b[1]));
  const walk = (n) => {
    const kids = [];
    for (const [name, v] of n.files) kids.push(['F', name, H('F\n' + JSON.stringify([name, v]))]);
    for (const [name, d] of n.dirs) kids.push(['D', name, walk(d)]);
    kids.sort(cmp);
    return H('D\n' + JSON.stringify(kids));
  };
  return walk(root);
}
const computeRoots = (entries) => ({ ftHash: treeRoot(entries, 'sha256'), mtHash: treeRoot(entries, 'mth') });

/** Ma trận phân loại 5 trạng thái (so khớp baseline <-> hiện tại). UNCHANGED chỉ được đếm. */
function classify(baseEntries, curEntries) {
  const b = new Map(baseEntries.map((e) => [e.path, e])), c = new Map(curEntries.map((e) => [e.path, e]));
  const findings = []; let unchanged = 0;
  for (const [p, be] of b) {
    const ce = c.get(p);
    if (!ce) { findings.push({ path: p, type: 'DELETED', severity: 'HIGH', expected: pick(be), actual: null, mtimeForged: false, mtimeDirection: null }); continue; }
    const sameHash = be.sha256 === ce.sha256, sameMth = be.mth === ce.mth;
    if (sameHash && sameMth) { unchanged++; continue; }
    if (!sameHash) {
      const forged = sameMth; // nội dung đổi nhưng mtime y nguyên => dấu hiệu giả mạo mtime
      findings.push({ path: p, type: 'MODIFIED', severity: forged ? 'CRITICAL' : 'HIGH', expected: pick(be), actual: pick(ce), mtimeForged: forged, mtimeDirection: dir(be, ce) });
    } else {
      findings.push({ path: p, type: 'TIMESTOMPED', severity: ce.mtimeMs < be.mtimeMs ? 'HIGH' : 'MEDIUM', expected: pick(be), actual: pick(ce), mtimeForged: false, mtimeDirection: dir(be, ce) });
    }
  }
  for (const [p, ce] of c) if (!b.has(p)) findings.push({ path: p, type: 'ADDED', severity: 'HIGH', expected: null, actual: pick(ce), mtimeForged: false, mtimeDirection: null });
  findings.sort((x, y) => (x.path < y.path ? -1 : 1));
  const count = (t) => findings.filter((f) => f.type === t).length;
  return { findings, summary: { unchanged, modified: count('MODIFIED'), timestomped: count('TIMESTOMPED'), added: count('ADDED'), deleted: count('DELETED') } };
}
const pick = (e) => ({ sha256: e.sha256, mtimeMs: e.mtimeMs });
const dir = (be, ce) => (ce.mtimeMs < be.mtimeMs ? 'BACKWARD' : ce.mtimeMs > be.mtimeMs ? 'FORWARD' : null);

module.exports = { H, hashFileStream, mthOf, scanDir, treeRoot, computeRoots, classify };
