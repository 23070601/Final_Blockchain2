# Daemon Crypto Worker (W3.1)

Dịch vụ Node.js chạy nền cho hệ thống giám sát toàn vẹn hồ sơ chống giả mạo trên Hyperledger Fabric.

## Chức năng chính
- **Quét đệ quy & băm stream SHA-256** (`src/crypto-worker.js`):
  - Chuẩn hóa đường dẫn `/` và Unicode **NFC**, bỏ qua symlink (`TC-26`), xử lý thư mục rỗng (`TC-25`) và hỗ trợ `excludePatterns`.
  - Ghi nhận lỗi đọc theo từng đường dẫn (`readErrors`) thành trạng thái `INCOMPLETE` thay vì kết luận nhầm `DELETED` hoặc `CLEAN` (`TC-06`).
- **Tính cây Merkle FTH/MTH & `diffTrees`**:
  - Khớp 100% `docs/hash-spec.md`, `tools/hash-reference.js` và `chaincode/docsapp/lib/hash.js`.
  - Phân loại 5 trạng thái (`UNCHANGED`, `MODIFIED` + `mtimeForged`/`CRITICAL`, `TIMESTOMPED`, `ADDED`, `DELETED`) và dựng cây `DiffNode`.
- **Lập lịch `node-cron` & sự kiện chaincode** (`src/scheduler.js`, `src/scanner-service.js`):
  - Tự dò thư mục bằng quyền `scanner` (`getDirectory`) và lắng nghe sự kiện `DirectoryCreated`/`DirectoryUpdated`/`BaselineApproved` để cập nhật lịch quét.
- **Kết nối Fabric Gateway** (`src/fabric-client.js`):
  - Sử dụng `@hyperledger/fabric-gateway` + `@grpc/grpc-js` với định danh `wallet/org1/scanner` (và `wallet/org1/admin-hang` khi chạy `capture-baseline`).
  - Chia chunk findings (`CHUNK_SIZE=200`), gọi `submitScanResult` -> `putScanFindingsChunk` -> `finalizeScan`.
  - Khi Fabric tạm mất kết nối (`FABRIC_UNAVAILABLE`), lưu hàng đợi `pendingSync` để tự động đồng bộ lại khi phục hồi (`TC-15`).
- **HTTP Control API** (`src/http-server.js`): `GET /health`, `GET /status`, `GET /scans`, `GET /scans/:scanId`, `POST /scans/:dirId/trigger`, `POST /baselines/:dirId/propose`, `POST /sync`.

## Cài đặt & Chạy
```bash
cd docs-integrity/daemon
npm install
cp .env.example .env

# Chạy kiểm thử đơn vị & tích hợp (không cần Docker)
npm test

# Chạy daemon nền
npm start

# Chạy các lệnh CLI
npm run capture-baseline -- DIR-0001
npm run scan-once -- DIR-0001
npm run sync
```

