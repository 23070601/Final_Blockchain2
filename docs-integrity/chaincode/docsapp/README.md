# Chaincode `docsapp` (W2.1)

Đặc tả: `../../docs/chaincode-spec.md`.

## Cấu trúc
- `package.json`, `index.js`: entrypoint `DocsAppContract` (`fabric-contract-api` ~2.5)
- `lib/hash.js`: tính lại cây Merkle FTH/MTH khớp `../../tools/hash-reference.js`
- `lib/docsapp.js`: quản lý thư mục, baseline 2 người + chunking, scan result + tự mở incident, vòng đời sự cố, kiểm toán (`getHistory`, `verifyAttestation`)
- `META-INF/statedb/couchdb/indexes/*.json`: 3 chỉ mục CouchDB (`indexIncidentStatus`, `indexBaselineStatus`, `indexScanDir`)
- `test/docsapp.test.js`: unit test tích hợp và đối chiếu 7 JSON Schema

## Chạy Unit Test
```bash
npm install
npm test
```
