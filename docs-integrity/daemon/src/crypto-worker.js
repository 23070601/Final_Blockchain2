'use strict';
/**
 * Crypto Worker (W3.1): quét đệ quy, băm stream SHA-256, dựng cây Merkle FTH/MTH và diffTrees.
 * Phải cho kết quả băm giống hệt docs/hash-spec.md, tools/hash-reference.js và chaincode/docsapp/lib/hash.js.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const H = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

/** SHA-256 nội dung tệp theo luồng (stream 64KB, không nạp toàn bộ tệp vào RAM). */
function hashFileStream(absPath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(absPath, { highWaterMark: 64 * 1024 });
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

/** MTH của một tệp = SHA256(path + "\n" + mtimeMs nguyên). */
const mthOf = (relPath, mtimeMs) => H(`${relPath}\n${String(Math.floor(mtimeMs))}`);

/** Chuyển danh sách glob đơn giản (vd: *.tmp, ~$*, logs/**) thành hàm kiểm tra khớp. */
function compileExcludeMatcher(excludePatterns = []) {
  const matchers = [];
  for (const raw of excludePatterns || []) {
    if (typeof raw !== 'string') continue;
    const pat = raw.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
    if (!pat) continue;
    const hasSlash = pat.includes('/');
    // Escape regex chars trừ * và ?
    let rx = pat.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    rx = rx.replace(/\*\*/g, '<<GLOBSTAR>>').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/<<GLOBSTAR>>/g, '.*');
    const re = new RegExp(`^${rx}$`);
    matchers.push({ hasSlash, re });
  }
  if (matchers.length === 0) return () => false;

  return (relPath) => {
    const base = path.posix.basename(relPath);
    for (const m of matchers) {
      if (m.hasSlash ? m.re.test(relPath) : m.re.test(base) || m.re.test(relPath)) {
        return true;
      }
    }
    return false;
  };
}

/** Thực thi async task với giới hạn concurrency để tránh cạn kiệt file descriptor khi quét 2.000-10.000 tệp. */
async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const n = Math.max(1, Math.min(concurrency, items.length || 1));
  const runners = Array.from({ length: n }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

/**
 * Quét đệ quy thư mục gốc:
 * - Bỏ qua symlink (không đi theo link ra ngoài root hoặc gây lặp vô hạn).
 * - Thư mục rỗng không gây lỗi và không tạo mục lá.
 * - Chuẩn hóa đường dẫn tương đối dấu '/' và Unicode NFC.
 * - Bắt lỗi đọc (EACCES/EPERM/...) theo từng đường dẫn vào readErrors thay vì làm sập hoặc báo nhầm DELETED.
 */
async function scanDirectory(rootDir, options = {}) {
  const startNs = process.hrtime.bigint();
  const isExcluded = compileExcludeMatcher(options.excludePatterns || []);
  const concurrency = options.concurrency || 8;

  const entries = [];
  const readErrors = [];
  const unreadableDirs = [];
  const skippedSymlinks = [];
  const pendingFiles = [];

  let rootStat;
  try {
    rootStat = await fs.promises.lstat(rootDir);
  } catch (err) {
    readErrors.push({ path: '.', phase: 'root', code: err.code || 'ERR_STAT', message: err.message });
    unreadableDirs.push('.');
    return {
      rootDir,
      entries: [],
      fileCount: 0,
      totalBytes: 0,
      readErrors,
      unreadableDirs,
      skippedSymlinks,
      durationMs: Number((process.hrtime.bigint() - startNs) / 1000000n)
    };
  }

  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    readErrors.push({
      path: '.',
      phase: 'root',
      code: 'ENOTDIR',
      message: `Đường dẫn gốc không phải thư mục hợp lệ: ${rootDir}`
    });
    unreadableDirs.push('.');
    return {
      rootDir,
      entries: [],
      fileCount: 0,
      totalBytes: 0,
      readErrors,
      unreadableDirs,
      skippedSymlinks,
      durationMs: Number((process.hrtime.bigint() - startNs) / 1000000n)
    };
  }

  async function walk(relRaw, relNorm) {
    const absDir = relRaw ? path.join(rootDir, relRaw) : rootDir;
    let dirents;
    try {
      dirents = await fs.promises.readdir(absDir, { withFileTypes: true });
    } catch (err) {
      const errPath = relNorm || '.';
      readErrors.push({ path: errPath, phase: 'readdir', code: err.code || 'ERR_READDIR', message: err.message });
      unreadableDirs.push(errPath);
      return;
    }

    for (const it of dirents) {
      const nextRaw = relRaw ? path.join(relRaw, it.name) : it.name;
      const nextNorm = (relNorm ? `${relNorm}/` : '') + it.name.normalize('NFC');

      if (it.isSymbolicLink()) {
        skippedSymlinks.push(nextNorm);
        continue;
      }
      if (isExcluded(nextNorm)) {
        continue;
      }
      if (it.isDirectory()) {
        await walk(nextRaw, nextNorm);
        continue;
      }
      if (it.isFile()) {
        pendingFiles.push({ abs: path.join(rootDir, nextRaw), relPath: nextNorm });
      }
    }
  }

  await walk('', '');

  await mapWithConcurrency(pendingFiles, concurrency, async (item) => {
    try {
      const st = await fs.promises.stat(item.abs);
      const mtimeMs = Math.floor(st.mtimeMs);
      const sha256 = await hashFileStream(item.abs);
      entries.push({
        path: item.relPath,
        sha256,
        size: st.size,
        mtimeMs,
        mth: mthOf(item.relPath, mtimeMs)
      });
    } catch (err) {
      readErrors.push({
        path: item.relPath,
        phase: 'readfile',
        code: err.code || 'ERR_READFILE',
        message: err.message
      });
    }
  });

  entries.sort((a, b) => Buffer.compare(Buffer.from(a.path, 'utf8'), Buffer.from(b.path, 'utf8')));
  readErrors.sort((a, b) => Buffer.compare(Buffer.from(a.path, 'utf8'), Buffer.from(b.path, 'utf8')));
  skippedSymlinks.sort((a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8')));

  const totalBytes = entries.reduce((sum, e) => sum + e.size, 0);
  const durationMs = Number((process.hrtime.bigint() - startNs) / 1000000n);

  return {
    rootDir,
    entries,
    fileCount: entries.length,
    totalBytes,
    readErrors,
    unreadableDirs,
    skippedSymlinks,
    durationMs
  };
}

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

const pickRef = (e) => ({ sha256: e.sha256, mtimeMs: e.mtimeMs });
const mtimeDir = (be, ce) => (ce.mtimeMs < be.mtimeMs ? 'BACKWARD' : ce.mtimeMs > be.mtimeMs ? 'FORWARD' : null);

/**
 * Thuật toán diffTrees: đối chiếu baseline entries với hiện tại theo ma trận 5 trạng thái.
 * Nếu đường dẫn nằm trong readErrors/unreadableDirs (TC-06), KHÔNG kết luận DELETED.
 */
function diffTrees(baseEntries, curEntries, options = {}) {
  const readErrors = options.readErrors || [];
  const unreadableDirs = options.unreadableDirs || [];
  const errPaths = new Set(readErrors.map((e) => e.path));
  const errDirs = new Set(unreadableDirs);

  const isUnreadable = (relPath) => {
    if (errDirs.has('.') || errPaths.has(relPath)) return true;
    for (const d of errDirs) {
      if (relPath === d || relPath.startsWith(d + '/')) return true;
    }
    return false;
  };

  const baseMap = new Map(baseEntries.map((e) => [e.path, e]));
  const curMap = new Map(curEntries.map((e) => [e.path, e]));

  const findings = [];
  let unchanged = 0;
  let unreadableCount = 0;

  for (const [p, be] of baseMap) {
    const ce = curMap.get(p);
    if (!ce) {
      if (isUnreadable(p)) {
        unreadableCount += 1;
        continue;
      }
      findings.push({
        path: p,
        type: 'DELETED',
        severity: 'HIGH',
        expected: pickRef(be),
        actual: null,
        mtimeForged: false,
        mtimeDirection: null
      });
      continue;
    }

    const sameHash = be.sha256 === ce.sha256;
    const sameMth = be.mth === ce.mth;
    if (sameHash && sameMth) {
      unchanged += 1;
      continue;
    }

    if (!sameHash) {
      const forged = sameMth;
      findings.push({
        path: p,
        type: 'MODIFIED',
        severity: forged ? 'CRITICAL' : 'HIGH',
        expected: pickRef(be),
        actual: pickRef(ce),
        mtimeForged: forged,
        mtimeDirection: mtimeDir(be, ce)
      });
    } else {
      findings.push({
        path: p,
        type: 'TIMESTOMPED',
        severity: ce.mtimeMs < be.mtimeMs ? 'HIGH' : 'MEDIUM',
        expected: pickRef(be),
        actual: pickRef(ce),
        mtimeForged: false,
        mtimeDirection: mtimeDir(be, ce)
      });
    }
  }

  for (const [p, ce] of curMap) {
    if (!baseMap.has(p)) {
      findings.push({
        path: p,
        type: 'ADDED',
        severity: 'HIGH',
        expected: null,
        actual: pickRef(ce),
        mtimeForged: false,
        mtimeDirection: null
      });
    }
  }

  findings.sort((x, y) => Buffer.compare(Buffer.from(x.path, 'utf8'), Buffer.from(y.path, 'utf8')));

  const count = (t) => findings.filter((f) => f.type === t).length;
  return {
    findings,
    summary: {
      unchanged,
      modified: count('MODIFIED'),
      timestomped: count('TIMESTOMPED'),
      added: count('ADDED'),
      deleted: count('DELETED')
    },
    unreadableCount,
    hasReadErrors: readErrors.length > 0,
    readErrors
  };
}

const STATE_PRIORITY = ['UNCHANGED', 'ADDED', 'DELETED', 'TIMESTOMPED', 'MODIFIED'];

/** Dựng cây DiffNode tô màu khớp openapi.yaml#/components/schemas/DiffNode. */
function buildDiffTree(baseEntries, curEntries, findings = []) {
  const stateByPath = new Map(findings.map((f) => [f.path, f.type]));
  const allPaths = new Set([...baseEntries.map((e) => e.path), ...curEntries.map((e) => e.path)]);

  const root = { name: '', kind: 'dir', state: 'UNCHANGED', dirs: new Map(), files: new Map() };
  for (const rel of allPaths) {
    const parts = rel.split('/');
    let cur = root;
    for (const seg of parts.slice(0, -1)) {
      if (!cur.dirs.has(seg)) {
        cur.dirs.set(seg, { name: seg, kind: 'dir', state: 'UNCHANGED', dirs: new Map(), files: new Map() });
      }
      cur = cur.dirs.get(seg);
    }
    const fileName = parts[parts.length - 1];
    cur.files.set(fileName, { name: fileName, kind: 'file', state: stateByPath.get(rel) || 'UNCHANGED' });
  }

  const finalize = (node) => {
    const children = [];
    for (const d of node.dirs.values()) children.push(finalize(d));
    for (const f of node.files.values()) children.push(f);
    children.sort((a, b) => Buffer.compare(Buffer.from(a.name, 'utf8'), Buffer.from(b.name, 'utf8')));

    let worstIdx = 0;
    for (const ch of children) {
      const idx = STATE_PRIORITY.indexOf(ch.state);
      if (idx > worstIdx) worstIdx = idx;
    }
    return {
      name: node.name || '/',
      kind: 'dir',
      state: STATE_PRIORITY[worstIdx],
      children
    };
  };

  return finalize(root);
}

/** Chia mảng thành các chunk kích thước <= chunkSize. */
function chunkArray(items, chunkSize = 200) {
  if (!Array.isArray(items) || items.length === 0) return [];
  const size = Math.max(1, Math.min(1000, chunkSize));
  const out = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

module.exports = {
  H,
  hashFileStream,
  mthOf,
  compileExcludeMatcher,
  scanDirectory,
  treeRoot,
  computeRoots,
  diffTrees,
  buildDiffTree,
  chunkArray
};

