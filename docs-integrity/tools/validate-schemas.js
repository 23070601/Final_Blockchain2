'use strict';
/** Validate docs/examples/*.json theo docs/schemas/*.schema.json (+ kiểm tra OpenAPI parse được và $ref hợp lệ). */
const fs = require('fs'), path = require('path');
const Ajv = require('ajv'); let yaml; try { yaml = require('js-yaml'); } catch (e) { yaml = null; }
const S = path.join(__dirname, '..', 'docs', 'schemas'), E = path.join(__dirname, '..', 'docs', 'examples');
const ajv = new Ajv({ allErrors: true, schemaId: 'auto' });
for (const f of fs.readdirSync(S)) ajv.addSchema(JSON.parse(fs.readFileSync(path.join(S, f), 'utf8')));
const map = { 'directory.json': 'directory', 'baseline.json': 'baseline', 'baseline-chunk.json': 'baseline-chunk', 'scan-result.json': 'scan-result', 'scan-findings-chunk.json': 'scan-findings-chunk', 'incident.json': 'incident' };
let bad = 0;
for (const [file, name] of Object.entries(map)) {
  const v = ajv.getSchema(name + '.schema.json'); const data = JSON.parse(fs.readFileSync(path.join(E, file), 'utf8'));
  if (v(data)) console.log('[PASS]', file, '<-', name + '.schema.json'); else { bad++; console.log('[FAIL]', file, JSON.stringify(v.errors, null, 1)); }
}
// Kiểm thử phủ định: dữ liệu sai phải bị từ chối
const neg = JSON.parse(fs.readFileSync(path.join(E, 'baseline.json'), 'utf8')); neg.status = 'HACKED'; neg.ftHash = 'xyz';
if (!ajv.getSchema('baseline.schema.json')(neg)) console.log('[PASS] dữ liệu sai (status lạ, hash sai định dạng) bị từ chối'); else { bad++; console.log('[FAIL] schema không chặn dữ liệu sai'); }
// OpenAPI
const oa = path.join(__dirname, '..', 'docs', 'api', 'openapi.yaml');
if (yaml && fs.existsSync(oa)) {
  const doc = yaml.load(fs.readFileSync(oa, 'utf8')); const refs = new Set();
  JSON.stringify(doc, (k, v) => { if (k === '$ref') refs.add(v); return v; });
  const miss = [...refs].filter((r) => r.startsWith('#/') && !r.slice(2).split('/').reduce((o, p) => o && o[p], doc));
  const ops = Object.values(doc.paths).reduce((n, p) => n + Object.keys(p).filter((m) => ['get', 'post', 'put', 'patch', 'delete'].includes(m)).length, 0);
  const noId = []; for (const [p, o] of Object.entries(doc.paths)) for (const [m, op] of Object.entries(o)) if (op.operationId === undefined && ['get','post','put','patch','delete'].includes(m)) noId.push(m + ' ' + p);
  if (!miss.length && !noId.length) console.log(`[PASS] openapi.yaml: ${Object.keys(doc.paths).length} đường dẫn, ${ops} thao tác, ${refs.size} $ref đều hợp lệ`); else { bad++; console.log('[FAIL] openapi.yaml', { miss, noId }); }
}
process.exit(bad ? 1 : 0);
