'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DocsAppContract = require('../lib/docsapp');
const { computeRoots } = require('../lib/hash');

// Load Ajv từ tools/node_modules để kiểm tra dữ liệu lưu trên World State khớp 100% JSON Schema
const Ajv = require('../../../tools/node_modules/ajv');
const ajv = new Ajv({ allErrors: true, schemaId: 'auto' });
const schemaDir = path.join(__dirname, '..', '..', '..', 'docs', 'schemas');
for (const f of fs.readdirSync(schemaDir)) {
  ajv.addSchema(JSON.parse(fs.readFileSync(path.join(schemaDir, f), 'utf8')));
}

function assertMatchesSchema(schemaName, obj) {
  const validate = ajv.getSchema(schemaName);
  assert.ok(validate, `Missing schema ${schemaName}`);
  const ok = validate(obj);
  assert.ok(ok, `Schema ${schemaName} failed: ${JSON.stringify(validate.errors)}`);
}

// ==================== Mock Fabric Stub & Context ====================

function makeIterator(entries) {
  let idx = 0;
  return {
    async next() {
      if (idx >= entries.length) return { value: undefined, done: true };
      const value = entries[idx++];
      return { value, done: idx >= entries.length ? false : false };
    },
    async close() {}
  };
}

class MockChaincode {
  constructor() {
    this.state = new Map();
    this.history = new Map();
    this.txSeq = 0;
    this.sec = 1764896400; // 2025-12-05T01:00:00Z
    this.events = [];
  }

  newContext(mspId, enrollmentId, role) {
    const self = this;
    self.txSeq += 1;
    self.sec += 5;
    const txId = `tx-${String(self.txSeq).padStart(4, '0')}`;
    const txTimestamp = { seconds: self.sec, nanos: 0 };

    const stub = {
      createCompositeKey(objectType, attrs = []) {
        return '\u0000' + [objectType, ...attrs].join('\u0000') + '\u0000';
      },
      getTxTimestamp() {
        return txTimestamp;
      },
      getTxID() {
        return txId;
      },
      async getState(key) {
        const val = self.state.get(key);
        return val ? Buffer.from(val) : Buffer.alloc(0);
      },
      async putState(key, buf) {
        const copy = Buffer.from(buf);
        self.state.set(key, copy);
        if (!self.history.has(key)) self.history.set(key, []);
        self.history.get(key).push({
          txId,
          timestamp: txTimestamp,
          isDelete: false,
          value: copy
        });
      },
      async getStateByPartialCompositeKey(objectType, attrs = []) {
        const prefix = '\u0000' + [objectType, ...attrs].join('\u0000') + '\u0000';
        const matched = [];
        for (const [k, v] of self.state.entries()) {
          if (k.startsWith(prefix)) {
            matched.push({ key: k, value: Buffer.from(v) });
          }
        }
        matched.sort((a, b) => a.key.localeCompare(b.key));
        return makeIterator(matched);
      },
      async getQueryResult(queryStr) {
        const { selector } = JSON.parse(queryStr);
        const matched = [];
        for (const [k, v] of self.state.entries()) {
          try {
            const doc = JSON.parse(v.toString('utf8'));
            const ok = Object.entries(selector).every(([sk, sv]) => doc[sk] === sv);
            if (ok) matched.push({ key: k, value: Buffer.from(v) });
          } catch {
            // bỏ qua giá trị không phải JSON (như seq~dir)
          }
        }
        return makeIterator(matched);
      },
      async getHistoryForKey(key) {
        const recs = self.history.get(key) || [];
        return makeIterator(recs.map((r) => ({ ...r, value: Buffer.from(r.value) })));
      },
      setEvent(name, payload) {
        self.events.push({ name, payload: JSON.parse(payload.toString('utf8')) });
      }
    };

    const clientIdentity = {
      getMSPID: () => mspId,
      getID: () => `x509::/OU=client/CN=${enrollmentId}::/C=US/O=Hyperledger`,
      getAttributeValue: (attr) => {
        if (attr === 'role') return role;
        if (attr === 'hf.EnrollmentID') return enrollmentId;
        return null;
      }
    };

    return { stub, clientIdentity };
  }
}

// ==================== Dữ liệu kiểm thử ====================

const exBaselineChunk = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', '..', '..', 'docs', 'examples', 'baseline-chunk.json'), 'utf8')
);
const exBaseline = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', '..', '..', 'docs', 'examples', 'baseline.json'), 'utf8')
);
const exScanResult = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', '..', '..', 'docs', 'examples', 'scan-result.json'), 'utf8')
);
const exScanFindings = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', '..', '..', 'docs', 'examples', 'scan-findings-chunk.json'), 'utf8')
);

test('DocsAppContract: tích hợp đầy đủ luồng nghiệp vụ, phân quyền 2 người, chunking, hash & schema', async () => {
  const cc = new MockChaincode();
  const contract = new DocsAppContract();

  const asAdmin = () => cc.newContext('Org1MSP', 'admin-hang', 'admin');
  const asScanner = () => cc.newContext('Org1MSP', 'scanner', 'scanner');
  const asAuditor = () => cc.newContext('Org2MSP', 'auditor-lan', 'auditor');
  const asRogueOrg1Auditor = () => cc.newContext('Org1MSP', 'rogue-auditor', 'auditor');

  // 1. Kiểm tra tính hash trên chaincode khớp docs/examples/baseline.json
  const roots = computeRoots(exBaselineChunk.entries);
  assert.equal(roots.ftHash, exBaseline.ftHash);
  assert.equal(roots.mtHash, exBaseline.mtHash);

  // 2. Tạo thư mục & phân quyền
  await assert.rejects(
    () => contract.createDirectory(asAuditor(), 'Hồ sơ', '/data/acc', '*/5 * * * *', '[]'),
    /FORBIDDEN_ROLE/
  );
  await assert.rejects(
    () => contract.createDirectory(asScanner(), 'Hồ sơ', '/data/acc', '*/5 * * * *', '[]'),
    /FORBIDDEN_ROLE/
  );

  const dir1 = JSON.parse(
    await contract.createDirectory(asAdmin(), 'Hồ sơ kế toán 2026', '/data/accounting', '*/5 * * * *', '["*.tmp"]')
  );
  assert.equal(dir1.dirId, 'DIR-0001');
  assertMatchesSchema('directory.schema.json', dir1);

  await assert.rejects(
    () => contract.createDirectory(asAdmin(), 'Trùng', '/data/accounting', '*/5 * * * *', '[]'),
    /ALREADY_EXISTS/
  );

  const updatedDir = JSON.parse(
    await contract.updateDirectory(asAdmin(), 'DIR-0001', JSON.stringify({ scanCron: '*/10 * * * *' }))
  );
  assert.equal(updatedDir.scanCron, '*/10 * * * *');
  assertMatchesSchema('directory.schema.json', updatedDir);

  // 3. Đề xuất Baseline v1 với chunkSize=2 (4 tệp -> 2 chunk)
  const b1Draft = JSON.parse(await contract.beginBaseline(asAdmin(), 'DIR-0001', '2'));
  assert.equal(b1Draft.version, 1);
  assert.equal(b1Draft.status, 'DRAFT');
  assertMatchesSchema('baseline.schema.json', b1Draft);

  const chunk0Entries = exBaselineChunk.entries.slice(0, 2);
  const chunk1Entries = exBaselineChunk.entries.slice(2, 4);

  // Chặn vượt chunkSize
  await assert.rejects(
    () => contract.putBaselineChunk(asAdmin(), 'DIR-0001', '1', '0', JSON.stringify(exBaselineChunk.entries)),
    /INVALID_ARGUMENT/
  );

  const c0 = JSON.parse(await contract.putBaselineChunk(asAdmin(), 'DIR-0001', '1', '0', JSON.stringify(chunk0Entries)));
  assertMatchesSchema('baseline-chunk.schema.json', c0);

  // Thiếu chunk 1 -> CHUNK_INCOMPLETE
  await assert.rejects(
    () => contract.submitBaseline(asAdmin(), 'DIR-0001', '1', '4', exBaseline.ftHash, exBaseline.mtHash),
    /CHUNK_INCOMPLETE/
  );

  const c1 = JSON.parse(await contract.putBaselineChunk(asAdmin(), 'DIR-0001', '1', '1', JSON.stringify(chunk1Entries)));
  assertMatchesSchema('baseline-chunk.schema.json', c1);

  // Hash khai báo sai -> HASH_MISMATCH
  await assert.rejects(
    () => contract.submitBaseline(asAdmin(), 'DIR-0001', '1', '4', 'a'.repeat(64), exBaseline.mtHash),
    /HASH_MISMATCH/
  );

  const b1Proposed = JSON.parse(
    await contract.submitBaseline(asAdmin(), 'DIR-0001', '1', '4', exBaseline.ftHash, exBaseline.mtHash)
  );
  assert.equal(b1Proposed.status, 'PROPOSED');
  assert.equal(b1Proposed.chunkCount, 2);
  assert.equal(b1Proposed.totalBytes, 77);
  assertMatchesSchema('baseline.schema.json', b1Proposed);

  // 4. Quy tắc hai người (T-case: Admin tự duyệt & cùng MSP bị từ chối)
  await assert.rejects(
    () => contract.approveBaseline(asAdmin(), 'DIR-0001', '1', 'tự duyệt'),
    /FORBIDDEN_ROLE/
  );
  await assert.rejects(
    () => contract.approveBaseline(asRogueOrg1Auditor(), 'DIR-0001', '1', 'cùng Org1'),
    /FORBIDDEN_SAME_ORG/
  );

  const b1Approved = JSON.parse(await contract.approveBaseline(asAuditor(), 'DIR-0001', '1', 'Đối chiếu OK'));
  assert.equal(b1Approved.status, 'APPROVED');
  assert.equal(b1Approved.decidedBy.mspId, 'Org2MSP');
  assertMatchesSchema('baseline.schema.json', b1Approved);

  // 5. Đề xuất v2 -> từ chối thiếu note -> từ chối có note -> đề xuất v3 -> duyệt -> v1 thành SUPERSEDED
  await contract.beginBaseline(asAdmin(), 'DIR-0001', '200');
  await contract.putBaselineChunk(asAdmin(), 'DIR-0001', '2', '0', JSON.stringify(exBaselineChunk.entries));
  await contract.submitBaseline(asAdmin(), 'DIR-0001', '2', '4', exBaseline.ftHash, exBaseline.mtHash);
  await assert.rejects(() => contract.rejectBaseline(asAuditor(), 'DIR-0001', '2', ''), /INVALID_ARGUMENT/);
  const b2Rej = JSON.parse(await contract.rejectBaseline(asAuditor(), 'DIR-0001', '2', 'Chưa đủ chứng từ'));
  assert.equal(b2Rej.status, 'REJECTED');

  await contract.beginBaseline(asAdmin(), 'DIR-0001', '200');
  await contract.putBaselineChunk(asAdmin(), 'DIR-0001', '3', '0', JSON.stringify(exBaselineChunk.entries));
  await contract.submitBaseline(asAdmin(), 'DIR-0001', '3', '4', exBaseline.ftHash, exBaseline.mtHash);
  await contract.approveBaseline(asAuditor(), 'DIR-0001', '3', 'Nâng lên v3');

  const b1Superseded = JSON.parse(await contract.getBaseline(asAuditor(), 'DIR-0001', '1'));
  assert.equal(b1Superseded.status, 'SUPERSEDED');

  // 6. Kiểm tra ScanResult (CLEAN + TAMPERED + tự mở sự cố)
  const cleanHeader = {
    baselineVersion: 3,
    startedAt: '2026-12-05T01:12:00.000Z',
    finishedAt: '2026-12-05T01:12:00.500Z',
    durationMs: 500,
    filesScanned: 4,
    ftHash: exBaseline.ftHash,
    mtHash: exBaseline.mtHash,
    verdict: 'CLEAN',
    summary: { unchanged: 4, modified: 0, timestomped: 0, added: 0, deleted: 0 },
    findingsChunkCount: 0
  };
  await assert.rejects(
    () => contract.submitScanResult(asAdmin(), 'SCAN-DIR-0001-20261205011200', 'DIR-0001', JSON.stringify(cleanHeader)),
    /FORBIDDEN_ROLE/
  );
  const cleanScan = JSON.parse(
    await contract.submitScanResult(asScanner(), 'SCAN-DIR-0001-20261205011200', 'DIR-0001', JSON.stringify(cleanHeader))
  );
  assertMatchesSchema('scan-result.schema.json', cleanScan);
  await contract.finalizeScan(asScanner(), 'SCAN-DIR-0001-20261205011200');

  // Quét phát hiện giả mạo (TAMPERED)
  const tamperedHeader = { ...exScanResult, baselineVersion: 3 };
  const tamperedScan = JSON.parse(
    await contract.submitScanResult(asScanner(), exScanResult.scanId, 'DIR-0001', JSON.stringify(tamperedHeader))
  );
  assert.equal(tamperedScan.verdict, 'TAMPERED');

  // Chưa gửi findings chunk mà finalize -> CHUNK_INCOMPLETE
  await assert.rejects(() => contract.finalizeScan(asScanner(), exScanResult.scanId), /CHUNK_INCOMPLETE/);

  const fChunk = JSON.parse(
    await contract.putScanFindingsChunk(asScanner(), exScanResult.scanId, '0', JSON.stringify(exScanFindings.findings))
  );
  assertMatchesSchema('scan-findings-chunk.schema.json', fChunk);

  const finalizedTampered = JSON.parse(await contract.finalizeScan(asScanner(), exScanResult.scanId));
  assert.equal(finalizedTampered.incidentId, 'INC-' + exScanResult.scanId);
  assertMatchesSchema('scan-result.schema.json', finalizedTampered);

  // 7. Vòng đời sự cố: OPEN -> ACKNOWLEDGED (Admin) -> RESOLVED (Admin) -> CLOSED (Auditor)
  const incOpen = JSON.parse(await contract.getIncident(asAuditor(), finalizedTampered.incidentId));
  assert.equal(incOpen.status, 'OPEN');
  assert.equal(incOpen.severity, 'CRITICAL');
  assertMatchesSchema('incident.schema.json', incOpen);

  await assert.rejects(() => contract.acknowledgeIncident(asAuditor(), incOpen.incidentId), /FORBIDDEN_ROLE/);
  const incAck = JSON.parse(await contract.acknowledgeIncident(asAdmin(), incOpen.incidentId));
  assert.equal(incAck.status, 'ACKNOWLEDGED');

  const incRes = JSON.parse(await contract.resolveIncident(asAdmin(), incOpen.incidentId, 'Đã khôi phục từ bản sao lưu'));
  assert.equal(incRes.status, 'RESOLVED');

  await assert.rejects(() => contract.closeIncident(asAdmin(), incOpen.incidentId, 'tự đóng'), /FORBIDDEN_ROLE/);
  await assert.rejects(
    () => contract.closeIncident(asRogueOrg1Auditor(), incOpen.incidentId, 'cùng Org1'),
    /FORBIDDEN_SAME_ORG/
  );
  const incClosed = JSON.parse(await contract.closeIncident(asAuditor(), incOpen.incidentId, 'Đã kiểm toán xong'));
  assert.equal(incClosed.status, 'CLOSED');
  assertMatchesSchema('incident.schema.json', incClosed);

  const closedList = JSON.parse(await contract.listIncidents(asAuditor(), 'CLOSED'));
  assert.equal(closedList.length, 1);

  // 8. Kiểm toán lịch sử & tra cứu chứng thực
  const hist = JSON.parse(await contract.getHistory(asAuditor(), 'base~DIR-0001~1'));
  assert.equal(hist.length, 4); // DRAFT -> PROPOSED -> APPROVED -> SUPERSEDED
  assert.deepEqual(hist.map((h) => h.value.status), ['DRAFT', 'PROPOSED', 'APPROVED', 'SUPERSEDED']);

  const attOk = JSON.parse(await contract.verifyAttestation(asAuditor(), 'DIR-0001', exBaseline.ftHash));
  assert.equal(attOk.verified, true);
  assert.equal(attOk.baselineVersion, 3);

  const attBad = JSON.parse(await contract.verifyAttestation(asAdmin(), 'DIR-0001', 'f'.repeat(64)));
  assert.equal(attBad.verified, false);
});

