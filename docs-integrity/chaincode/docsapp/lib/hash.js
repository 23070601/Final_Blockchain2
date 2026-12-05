'use strict';

const crypto = require('crypto');

const H = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

/** MTH của một tệp = SHA256(path + "\n" + mtimeMs nguyên). Khớp tools/hash-reference.js. */
const mthOf = (relPath, mtimeMs) => H(relPath + '\n' + String(Math.floor(mtimeMs)));

/** Dựng cây Merkle từ mảng entries -> hash gốc. field = 'sha256' (FTH) hoặc 'mth' (MTH). */
function treeRoot(entries, field) {
  const root = { dirs: new Map(), files: new Map() };
  for (const e of entries) {
    const parts = e.path.split('/');
    let n = root;
    for (const p of parts.slice(0, -1)) {
      if (!n.dirs.has(p)) n.dirs.set(p, { dirs: new Map(), files: new Map() });
      n = n.dirs.get(p);
    }
    n.files.set(parts[parts.length - 1], e[field]);
  }
  const cmp = (a, b) => Buffer.compare(Buffer.from(a[1], 'utf8'), Buffer.from(b[1], 'utf8'));
  const walk = (n) => {
    const kids = [];
    for (const [name, v] of n.files) kids.push(['F', name, H('F\n' + JSON.stringify([name, v]))]);
    for (const [name, d] of n.dirs) kids.push(['D', name, walk(d)]);
    kids.sort(cmp);
    return H('D\n' + JSON.stringify(kids));
  };
  return walk(root);
}

const computeRoots = (entries) => ({
  ftHash: treeRoot(entries, 'sha256'),
  mtHash: treeRoot(entries, 'mth')
});

module.exports = { H, mthOf, treeRoot, computeRoots };

