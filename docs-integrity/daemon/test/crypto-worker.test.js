'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const worker = require('../src/crypto-worker');
const hashRef = require('../../tools/hash-reference');
const { buildBaseline200, buildFilesystemFixtures } = require('../../tools/generate-w13-dataset');
const Ajv = require('../../tools/node_modules/ajv');

const ajv = new Ajv({ allErrors: true, schemaId: 'auto' });
const schemaDir = path.join(__dirname, '..', '..', 'docs', 'schemas');
for (const f of fs.readdirSync(schemaDir)) {
  ajv.addSchema(JSON.parse(fs.readFileSync(path.join(schemaDir, f), 'utf8')));
}

function makeTempDir(prefix = 'w31-cw-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('CryptoWorker khớp 100% test vector của tools/hash-reference.js', async () => {
  const root = makeTempDir();
  try {
    const T0 = 1700000000;
    const put = (rel, content, t = T0) => {
      const f = path.join(root, rel);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(f, content);
      fs.utimesSync(f, t, t);
    };
    put('ledger/2026-q1.csv', 'id,amount\n1,100\n2,250\n');
    put('ledger/2026-q2.csv', 'id,amount\n3,75\n');
    put('invoices/INV-001.txt', 'Invoice 001: 1200 USD\n');
    put('readme.txt', 'Ho so ke toan mau\n');

    const scan = await worker.scanDirectory(root);
    const refEntries = await hashRef.scanDir(root);
    assert.deepEqual(scan.entries, refEntries);

    const roots = worker.computeRoots(scan.entries);
    assert.equal(roots.ftHash, '5d69157af15ee9c20c473892c95d0fee41915c71f363ca0113c2ed43c5d44d0b');
    assert.equal(roots.mtHash, '7f137e3040df9cdf32d76f709367fa08d42a8e7d4cb476fc3687c983a20f117e');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('W1.3 Dataset 200 tệp: TC-01..TC-05, TC-16..TC-20 & kiểm tra JSON Schema findings', async () => {
  const root = makeTempDir('w13-200-');
  try {
    const count = buildBaseline200(root);
    assert.equal(count, 200);

    const baseScan = await worker.scanDirectory(root);
    assert.equal(baseScan.fileCount, 200);
    assert.equal(baseScan.readErrors.length, 0);
    const baseRoots = worker.computeRoots(baseScan.entries);

    // TC-01: quét sạch không đổi
    const cleanScan = await worker.scanDirectory(root);
    assert.deepEqual(worker.computeRoots(cleanScan.entries), baseRoots);
    assert.equal(worker.diffTrees(baseScan.entries, cleanScan.entries).findings.length, 0);

    // TC-02, TC-03, TC-04, TC-05, TC-17, TC-20
    const hd1Path = path.join(root, 'set-01/01-invoices/HD001.csv');
    const hd1Orig = fs.readFileSync(hd1Path, 'utf8');
    const hd1Mtime = fs.statSync(hd1Path).mtimeMs / 1000;
    // Sửa 1 chữ số trong HD001.csv nhưng giữ nguyên mtime -> MODIFIED + mtimeForged + CRITICAL (TC-17)
    fs.writeFileSync(hd1Path, hd1Orig.replace('11519200', '11519201'));
    fs.utimesSync(hd1Path, hd1Mtime, hd1Mtime);

    // TC-03: thêm extra-sample.csv
    fs.writeFileSync(path.join(root, 'set-01/01-invoices/extra-sample.csv'), 'a,b\n1,2\n');

    // TC-04: xóa PC001.csv
    fs.unlinkSync(path.join(root, 'set-01/02-vouchers/payments/PC001.csv'));

    // TC-05: chỉ lùi mtime reconciliation.txt -> TIMESTOMPED HIGH BACKWARD
    const recPath = path.join(root, 'set-01/04-reconciliation/reconciliation.txt');
    const recMtime = fs.statSync(recPath).mtimeMs / 1000;
    fs.utimesSync(recPath, recMtime - 3600, recMtime - 3600);

    // TC-19: di chuyển HD002.csv sang thư mục khác -> DELETED + ADDED giữ nguyên sha256
    const hd2Old = path.join(root, 'set-02/01-invoices/HD002.csv');
    const hd2New = path.join(root, 'set-02/04-reconciliation/HD002.csv');
    const hd2Bytes = fs.readFileSync(hd2Old);
    fs.unlinkSync(hd2Old);
    fs.writeFileSync(hd2New, hd2Bytes);

    const curScan = await worker.scanDirectory(root);
    const diff = worker.diffTrees(baseScan.entries, curScan.entries);

    assert.equal(diff.summary.unchanged, 196);
    assert.equal(diff.summary.modified, 1);
    assert.equal(diff.summary.timestomped, 1);
    assert.equal(diff.summary.added, 2);
    assert.equal(diff.summary.deleted, 2);

    const fHd1 = diff.findings.find((f) => f.path === 'set-01/01-invoices/HD001.csv');
    assert.equal(fHd1.type, 'MODIFIED');
    assert.equal(fHd1.severity, 'CRITICAL');
    assert.equal(fHd1.mtimeForged, true);

    const fRec = diff.findings.find((f) => f.path === 'set-01/04-reconciliation/reconciliation.txt');
    assert.equal(fRec.type, 'TIMESTOMPED');
    assert.equal(fRec.severity, 'HIGH');
    assert.equal(fRec.mtimeDirection, 'BACKWARD');

    const fHd2Del = diff.findings.find((f) => f.path === 'set-02/01-invoices/HD002.csv');
    const fHd2Add = diff.findings.find((f) => f.path === 'set-02/04-reconciliation/HD002.csv');
    assert.equal(fHd2Del.type, 'DELETED');
    assert.equal(fHd2Add.type, 'ADDED');
    assert.equal(fHd2Del.expected.sha256, fHd2Add.actual.sha256);

    // Validate chunk against scan-findings-chunk.schema.json
    const validateChunk = ajv.getSchema('scan-findings-chunk.schema.json');
    const chunkObj = {
      docType: 'scanFindings',
      scanId: 'SCAN-DIR-0001-20261205120000',
      chunkNo: 0,
      findings: diff.findings
    };
    assert.ok(validateChunk(chunkObj), JSON.stringify(validateChunk.errors));

    const tree = worker.buildDiffTree(baseScan.entries, curScan.entries, diff.findings);
    assert.equal(tree.kind, 'dir');
    assert.equal(tree.state, 'MODIFIED');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('TC-06: Lỗi đọc tệp được ghi nhận vào readErrors và KHÔNG báo nhầm DELETED', async (t) => {
  if (typeof process.geteuid === 'function' && process.geteuid() === 0) {
    t.skip('Đang chạy quyền root nên chmod 000 vẫn đọc được');
    return;
  }
  const root = makeTempDir('w31-readerr-');
  const locked = path.join(root, 'set-01/03-ledgers/cash-ledger.csv');
  try {
    fs.mkdirSync(path.dirname(locked), { recursive: true });
    fs.writeFileSync(locked, 'posting_date,balance\n2026-09-04,1000\n');
    fs.writeFileSync(path.join(root, 'ok.txt'), 'ok');

    const baseScan = await worker.scanDirectory(root);
    assert.equal(baseScan.fileCount, 2);

    fs.chmodSync(locked, 0o000);
    const curScan = await worker.scanDirectory(root);

    assert.equal(curScan.readErrors.length, 1);
    assert.equal(curScan.readErrors[0].path, 'set-01/03-ledgers/cash-ledger.csv');
    assert.equal(curScan.fileCount, 1);

    const diff = worker.diffTrees(baseScan.entries, curScan.entries, {
      readErrors: curScan.readErrors,
      unreadableDirs: curScan.unreadableDirs
    });
    assert.equal(diff.hasReadErrors, true);
    assert.equal(diff.unreadableCount, 1);
    assert.equal(diff.summary.deleted, 0);
    assert.equal(diff.findings.length, 0);
  } finally {
    try {
      fs.chmodSync(locked, 0o644);
    } catch {
      // ignore
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('TC-23..TC-26 & excludePatterns: Unicode NFC, thư mục sâu, thư mục rỗng, bỏ qua symlink', async () => {
  const root = makeTempDir('w31-fx-');
  try {
    buildFilesystemFixtures(root);
    fs.writeFileSync(path.join(root, 'temp.tmp'), 'ignored');
    fs.writeFileSync(path.join(root, '~$lock.docx'), 'ignored');

    const scan = await worker.scanDirectory(root, { excludePatterns: ['*.tmp', '~$*'] });
    assert.equal(scan.readErrors.length, 0);
    const paths = scan.entries.map((e) => e.path);
    assert.ok(paths.includes('Hồ sơ tháng 11/Phiếu thu tháng 11.csv'));
    assert.ok(paths.includes('archive/2026/11/branch-a/cash/approved/ledger.csv'));
    assert.ok(paths.includes('symlink-tests/real-file.txt'));
    assert.ok(!paths.some((p) => p.includes('in-root-link') || p.includes('out-of-root-etc')));
    assert.ok(!paths.some((p) => p.endsWith('.tmp') || p.includes('~$')));
    assert.ok(scan.skippedSymlinks.length >= 1);

    // Thư mục rỗng hoàn toàn
    const emptyRes = await worker.scanDirectory(path.join(root, 'empty-folder'));
    assert.equal(emptyRes.fileCount, 0);
    assert.equal(emptyRes.readErrors.length, 0);
    assert.equal(
      worker.computeRoots(emptyRes.entries).ftHash,
      worker.H('D\n[]')
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
