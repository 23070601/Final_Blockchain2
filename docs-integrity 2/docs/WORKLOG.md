# Tường trình công việc - TV1 (Hằng), Lead Dev

Quy ước mỗi mục: **Mục tiêu / Đã làm gì / Làm như thế nào / Phương pháp và lý do / Kiểm chứng / Việc còn lại**.
Phần "Kiểm chứng" ghi rõ cái gì đã chạy thật và cái gì **chưa** chạy được.

---
## Nhật ký 1 - Ngày 1 (04/12) - W1.1

### Mục tiêu (theo Task.xlsx)
Dựng hạ tầng Hyperledger Fabric 2 Org (Security, Audit), CouchDB, Fabric CA, channel `docschannel`;
chốt cấu trúc dữ liệu JSON và OpenAPI. Đầu ra: mạng Fabric chạy được, file cấu trúc API và Chaincode.
Những việc của Ngày 2 đến Ngày 4 (W2.1 chaincode, W3.1 daemon, W4.1 backend) đều dựa vào đầu ra này.

### A. Dựng mạng Fabric
**Đã làm:** Viết 5 script trong `network/`: kiểm tra môi trường, tải Fabric, dựng mạng, xác minh, dọn mạng.
**Như thế nào:** Dùng `fabric-samples/test-network` của Fabric 2.5 LTS với lệnh
`./network.sh up createChannel -c docschannel -ca -s couchdb` (`-ca` = Fabric CA, `-s couchdb` = state DB).
**Phương pháp và lý do:**
- Dùng lại test-network thay vì tự viết `crypto-config`/`configtx` vì (1) khớp buổi thực hành 1 mà giảng viên đã chấm, (2) ít rủi ro cho demo, (3) tiết kiệm thời gian cho phần Daemon/Backend là phần chính của đề tài.
- Giữ tên Org1/Org2 và ánh xạ nghiệp vụ: Org1MSP = Security Org, Org2MSP = Audit Org. Đổi tên MSP thật sự cần sửa nhiều file cấu hình mà không thêm giá trị cho demo.
- `04-verify-network.sh` kiểm tra bốn lớp: container (orderer, 2 peer, 3 CA, 2 CouchDB), mỗi peer đã join `docschannel` (`peer channel list/getinfo`), CouchDB trả version, CA trả `cainfo`; ghi log vào `evidence/` để làm ảnh minh chứng báo cáo.
**Kiểm chứng:** Đã kiểm tra cú pháp bash (`bash -n`) cả 5 script. **Chưa chạy thật**: môi trường làm việc của mình không có Docker và không có mạng internet, nên không dựng được mạng Fabric. Cần Hằng chạy trên máy (xem mục "Việc cần Hằng làm").

### B. Chốt chuẩn băm FTH/MTH (`docs/hash-spec.md`)
**Đã làm:** Định nghĩa chính xác cách tính SHA-256 theo luồng, MTH, cây Merkle FTH/MTH và ma trận 5 trạng thái; viết bản cài đặt tham chiếu `tools/hash-reference.js` và bộ test `tools/hash-selftest.js`.
**Như thế nào:** Cây Merkle trên cấu trúc thư mục; lá `SHA256("F\n"+JSON([name,value]))`, nút thư mục `SHA256("D\n"+JSON(danh sách con đã sắp xếp))`; MTH = `SHA256(path+"\n"+mtimeMs)`.
**Phương pháp và lý do:**
- Phải chốt ngay từ Ngày 1 vì Daemon (Ngày 3) và Chaincode (Ngày 2, tính lại hash từ chunk) phải ra **cùng một kết quả**; nếu mỗi bên hiểu khác nhau thì baseline sẽ không bao giờ khớp.
- Tiền tố `F`/`D` (domain separation) tránh nhầm lá với nút trong; mã hóa bằng JSON tránh nhập nhằng khi tên tệp chứa ký tự đặc biệt; chuẩn hóa NFC và sắp xếp theo byte UTF-8 để kết quả giống nhau trên mọi hệ điều hành.
- Có bản tham chiếu chạy được cùng test vector cố định, để Ngày 3 chỉ cần lấy hàm ra dùng và đối chiếu.
**Kiểm chứng (đã chạy thật):** `node tools/hash-selftest.js` đạt **11/11**: quét tái lập được, không phụ thuộc thứ tự, khớp test vector (FTH `5d69157a...d44d0b`, MTH `7f137e30...0f117e`), và đủ 5 trạng thái: UNCHANGED, MODIFIED (sửa 1 ký tự), timestomp kinh điển (nội dung đổi + lùi mtime), TIMESTOMPED (chỉ lùi mtime), ADDED và DELETED. Test cho thấy một bộ giám sát chỉ nhìn mtime sẽ bị qua mặt (MTH không đổi) trong khi FTH vẫn đổi.

### C. Chốt cấu trúc dữ liệu JSON (`docs/schemas/`, `docs/examples/`)
**Đã làm:** 7 JSON Schema (draft-07): directory, baseline (header), baseline-chunk, scan-result, scan-findings-chunk, incident và common; 6 file dữ liệu mẫu.
**Như thế nào:** Schema nghiêm ngặt (`additionalProperties:false`, hash đúng 64 ký tự hex, ID theo mẫu). Dữ liệu mẫu **không viết tay** mà sinh từ `tools/make-examples.js` chạy trên thư mục kế toán mẫu và một kịch bản tấn công (sửa nội dung + lùi mtime, xóa 1 tệp, chèn 1 tệp lạ), nên hash là hash thật.
**Phương pháp và lý do:**
- Tách header và chunk (chunking): baseline 5.000 tệp không bị nhét vào một giao dịch; mỗi chunk khoảng 200 mục. Khớp yêu cầu "chunking" của W2.1 và điểm "chia nhỏ chunk khi commit Baseline" trong slide 14.
- Chỉ lưu finding cho tệp có biến động; tệp UNCHANGED chỉ đếm, để sổ cái gọn.
**Kiểm chứng (đã chạy thật):** `node tools/validate-schemas.js` đạt 6/6 ví dụ hợp lệ và 1 ca phủ định (status lạ, hash sai định dạng) bị từ chối. Kết quả kịch bản tấn công: `TAMPERED`, 3 finding (DELETED, MODIFIED/CRITICAL/mtimeForged, ADDED), sự cố mức CRITICAL.

### D. Chốt Chaincode DocsApp (`docs/chaincode-spec.md`)
**Đã làm:** Đặc tả đầy đủ các hàm theo nhóm Thư mục, Baseline, Kết quả quét, Sự cố, Kiểm toán; khóa World State, quyền theo role, sự kiện, mã lỗi, chunking, chỉ mục CouchDB.
**Phương pháp và lý do:**
- **Quy tắc hai người ép ở tầng chaincode**, không chỉ ở Backend: `approveBaseline` kiểm tra role = auditor **và** MSP người duyệt khác MSP người đề xuất bằng `ctx.clientIdentity`. Nhờ vậy kịch bản "Admin tự duyệt baseline" (T-case trong báo cáo) bị chặn dù Backend hay PostgreSQL bị sửa.
- Chính sách chứng thực `AND(Org1, Org2)`: mọi thay đổi đều cần chữ ký của cả hai tổ chức.
- `submitBaseline` **tính lại FTH/MTH từ các chunk đã lưu** và so với giá trị khai báo, để không ai chèn chunk giả sau khi đã khai báo hash gốc.
- Dùng `getTxTimestamp()` thay `Date.now()` để các peer ra cùng kết quả (tránh lỗi read/write set không khớp).
- Phát sự kiện cho từng bước để Block Listener dựng lại PostgreSQL khi dữ liệu off-chain bị xóa (kịch bản test tự phục hồi ở W5.4).
**Kiểm chứng:** Là đặc tả, chưa có mã; sẽ được kiểm chứng bằng Unit Test ở W2.4.

### E. Chốt OpenAPI (`docs/api/openapi.yaml`)
**Đã làm:** OpenAPI 3.0.3 với 25 đường dẫn, 30 thao tác thuộc 9 nhóm: Auth, Users, Directories, Baselines, Scans, Incidents, Ledger, Reports, Realtime (SSE, health).
**Phương pháp và lý do:** Thiết kế theo đúng 12 màn hình trong wireframe của Ngọc (Diff Viewer có `/scans/{id}/diff`, Explorer có `/ledger/*`, Tra cứu chứng thực có `/attestations/{dirId}`) để Ngọc ghép API ở Ngày 4 không phải đổi hợp đồng. Mỗi thao tác nghiệp vụ gắn role cần thiết trong mô tả; lỗi dùng chung một dạng `Error{code,message}` khớp mã lỗi chaincode.
**Kiểm chứng (đã chạy thật):** Tệp parse được; cả 35 `$ref` đều trỏ tới đối tượng tồn tại; mọi thao tác có `operationId`. **Chưa** kiểm bằng công cụ OpenAPI chuyên dụng (không có sẵn, không có mạng); nên dán vào https://editor.swagger.io để xem lại.

### Các quyết định cần Hằng xác nhận
1. **Định nghĩa timestomp:** nội dung đổi + mtime giữ nguyên/lùi = `MODIFIED` mức CRITICAL có cờ `mtimeForged`; chỉ mtime đổi = `TIMESTOMPED`. Nếu giảng viên hiểu "TIMESTOMPED" là trường hợp kia thì chỉ cần đổi nhãn, logic không đổi.
2. **Vòng đời sự cố:** Admin tiếp nhận và xử lý, **Auditor đóng**. Đây là suy ra từ slide 7-8 (Admin "xử lý sự cố", Auditor "kiểm toán"); cần Hồng Anh (TV3) thống nhất khi vẽ quy trình.
3. **Chunk size 200:** giá trị khởi đầu, sẽ chỉnh theo số liệu benchmark.
4. **Backend giữ ví định danh Fabric** (admin, auditor, scanner) và ký thay người dùng theo role. Đơn giản cho demo nhưng là hạn chế (ví tập trung); nên ghi vào mục Hạn chế của báo cáo.
5. **Org1/Org2 giữ nguyên tên**, tên Security/Audit chỉ ở tầng ứng dụng.

### Việc cần Hằng làm để đóng W1.1 (chạy trên máy có Docker)
```bash
cd network && ./01-prereq-check.sh && ./02-bootstrap-fabric.sh && ./03-network-up.sh && ./04-verify-network.sh
```
Kết quả đạt khi dòng cuối của log là `KẾT QUẢ: ĐẠT`, kèm 8 dòng `[OK]` container, hai peer `đã join docschannel`.
Lưu file `evidence/verify-network-*.log` và chụp ảnh `docker ps` làm bằng chứng. Nếu có lỗi, gửi log cho mình.
Lưu ý: nếu `FABRIC_VERSION=2.5.9` không tải được, đặt biến `FABRIC_VERSION` sang bản 2.5.x khác.

### Việc tiếp theo (Ngày 2, W2.1)
Đăng ký danh tính qua Fabric CA có thuộc tính `role` (admin, auditor, scanner), cài đặt chaincode `docsapp` theo
`chaincode-spec.md`, deploy lên `docschannel` bằng `./network.sh deployCC -ccep "AND('Org1MSP.peer','Org2MSP.peer')"`.
Chuyển `docs/` cho Ngọc, Hồng Anh, Lan Anh ngay khi W1.1 chạy được (các việc W1.x của họ là độc lập, nhưng W2.2/W2.3/W2.4 cần JSON và hàm đã chốt).


---
## Nhật ký 2 - Ngày 2 (04/12) - Kiểm chứng W1.1 & Triển khai W2.1

### Đóng W1.1 (Kiểm tra thực tế trên máy có Docker)
- **Kiểm chứng `tools/` (đã chạy thật):** Cài dependencies (`npm install` trong `tools/`), chạy `npm run test:hash` đạt **11/11** và `npm run validate` đạt **6/6 ví dụ hợp lệ**, 1 ca phủ định bị chặn, `openapi.yaml` hợp lệ (25 đường dẫn, 30 thao tác, 35 `$ref`).
- **Phát hiện & chỉnh sửa `network/env.sh`:** Máy cài đặt `fabric-samples` v2.5.9 tại `$HOME/fabric/fabric-samples` thay vì `$HOME/fabric-samples`; đã cập nhật `env.sh` tự động nhận diện cả hai đường dẫn.
- **Kiểm chứng mạng Fabric (đã chạy thật):** Chạy `./02-bootstrap-fabric.sh`, `./03-network-up.sh`, `./04-verify-network.sh`. Tất cả 8 container chạy ổn định (`orderer`, 2 peer, 3 CA v1.5.17, 2 CouchDB 3.4.2), cả hai peer đã join `docschannel` (block height 3). Log bằng chứng: `evidence/verify-network-20261204-170921.log`.

### Mục tiêu W2.1 (theo Task.xlsx)
Cấp danh tính qua Fabric CA (`admin`, `auditor`, `scanner`); lập trình và deploy Chaincode `docsapp` (thư mục, baseline 2 người, scan result, sự cố, chunking) lên `docschannel` với chính sách chứng thực `AND('Org1MSP.peer','Org2MSP.peer')`.

### A. Cấp danh tính qua Fabric CA (`network/05-enroll-identities.sh`)
**Đã làm:** Viết và chạy script đăng ký & cấp chứng chỉ số (ecert có thuộc tính `role`) vào `wallet/`:
- `Org1MSP`: `admin-hang` (`role=admin:ecert`), `scanner` (`role=scanner:ecert`).
- `Org2MSP`: `auditor-lan` (`role=auditor:ecert`).
**Như thế nào:** Dùng `fabric-ca-client register --id.attrs 'role=...:ecert'` và `fabric-ca-client enroll --enrollment.attrs "role,hf.EnrollmentID"`, kèm `config.yaml` NodeOUs.
**Kiểm chứng (đã chạy thật):** Kiểm tra `openssl x509` trên cả 3 cert đều chứa đúng thuộc tính `role` tương ứng trong ecert extension.

### B. Lập trình Chaincode `docsapp` (`chaincode/docsapp/`)
**Đã làm:** Cài đặt đầy đủ `DocsAppContract` (`index.js`, `lib/docsapp.js`, `lib/hash.js`), 3 chỉ mục CouchDB trong `META-INF/statedb/couchdb/indexes/`, và bộ unit test `test/docsapp.test.js`.
**Như thế nào:**
- `lib/hash.js` dùng chung thuật toán cây Merkle FTH/MTH từ `tools/hash-reference.js` để `submitBaseline` tính lại FTH/MTH từ các chunk đã lưu và đối chiếu trước khi chuyển `DRAFT -> PROPOSED`.
- Ép quyền ở tầng chaincode qua `ctx.clientIdentity` (`getMSPID()`, `getAttributeValue('role')`): chặn sai role (`FORBIDDEN_ROLE`) và chặn cùng tổ chức (`FORBIDDEN_SAME_ORG`) ở `approveBaseline`, `rejectBaseline`, `closeIncident`.
- Dùng `ctx.stub.getTxTimestamp()` cho mọi dấu thời gian và composite key (`dir~`, `base~`, `bchunk~`, `scan~`, `sfind~`, `inc~`, `seq~`) khớp `docs/chaincode-spec.md`.
- Lưu trạng thái finalize của phiên quét ở khóa phụ `scanstate~{scanId}` để bản ghi `scanResult` giữ nguyên cấu trúc nghiêm ngặt (`additionalProperties: false`) của `scan-result.schema.json`.
- Hỗ trợ chuyển đổi khóa dạng `base~DIR-0001~1` sang composite key thật trong `getHistory`.
**Lưu ý kỹ thuật đã phát hiện khi deploy thật:** `fabric-contract-api` dùng độ dài hàm (`fn.length`) để kiểm tra số tham số; các hàm có tham số mặc định ES6 (`= ''`) bị peer từ chối khi truyền đủ tham số (`Expected 3 parameters, but 4 have been supplied`). Đã bỏ giá trị mặc định ở chữ ký hàm và xử lý giá trị rỗng bên trong thân hàm, nâng cấp lên `v1.1` (sequence 2).
**Kiểm chứng (đã chạy thật):** `npm test` đạt 100% (bao gồm kiểm tra khớp 7 JSON Schema bằng Ajv).

### C. Deploy & Kiểm chứng End-to-End trên `docschannel`
**Đã làm:** Viết `network/06-deploy-chaincode.sh` và `network/07-verify-w21.sh`.
**Kiểm chứng (đã chạy thật):**
- `docsapp` v1.1 (sequence 2) đã commit trên `docschannel` với endorsement policy `AND('Org1MSP.peer','Org2MSP.peer')`; CouchDB đã tạo đủ 3 index (`indexBaselineStatus`, `indexIncidentStatus`, `indexScanDir`).
- Chạy `07-verify-w21.sh` bằng 3 ví `wallet/` vừa cấp: xác nhận luồng `createDirectory` -> `beginBaseline`/`putBaselineChunk`/`submitBaseline` -> `approveBaseline` (Org2) -> `submitScanResult`/`putScanFindingsChunk`/`finalizeScan` (TAMPERED tự mở Incident CRITICAL) -> `acknowledgeIncident`/`resolveIncident` (Admin) -> `closeIncident` (Auditor) -> `listIncidents('CLOSED')`, `getHistory`, `verifyAttestation`, đồng thời chặn đúng `FORBIDDEN_ROLE` khi Auditor tạo thư mục, Admin tự duyệt baseline, hoặc Admin tự đóng sự cố.
- Log bằng chứng: `evidence/verify-w21-20261204-171655.log`.

### Việc tiếp theo (Ngày 3, W3.1)
Lập trình Daemon Crypto Worker (Node.js): quét đệ quy, băm stream SHA-256, tính cây FTH/MTH, thuật toán `diffTrees`, lịch `node-cron` và kết nối Fabric Gateway sử dụng định danh `scanner` trong `wallet/`.

---
## Nhật ký 3 - Ngày 3 (05/12) - W3.1 (Đọc W1.3 & Triển khai Daemon Crypto Worker)

### Mục tiêu W3.1 (theo Task.xlsx & W1.3)
Lập trình Daemon Crypto Worker (Node.js): quét đệ quy, băm stream SHA-256, tính cây Merkle FTH/MTH, thuật toán `diffTrees`, lịch `node-cron`, kết nối Fabric Gateway (`@hyperledger/fabric-gateway`), đồng thời đáp ứng các yêu cầu từ W1.3 (bộ dữ liệu 200 tài liệu kế toán, bỏ qua symlink, thư mục rỗng, đường dẫn Unicode NFC, xử lý lỗi đọc tệp và mất kết nối Fabric).

### A. Chuẩn bị bộ dữ liệu W1.3 (`tools/generate-w13-dataset.js`, `datasets/baseline-200/`)
**Đã làm:** Viết công cụ sinh đúng 200 tệp kế toán trong 40 set (`set-01`..`set-40`) từ đặc tả W1.3, kèm chế độ sinh filesystem fixtures (`--fx`: Unicode NFC, thư mục sâu, thư mục rỗng, symlink) và benchmark corpus (`--bench 2000/10000`).

### B. Lập trình Daemon Crypto Worker (`daemon/`)
**Đã làm:**
- `src/crypto-worker.js`: quét đệ quy bất đồng bộ với concurrency giới hạn, băm stream SHA-256 (64KB), chuẩn hóa đường dẫn Unicode NFC, hỗ trợ `excludePatterns`, bỏ qua symlink (`TC-26`), xử lý thư mục rỗng (`TC-25`), gom lỗi đọc (`readErrors`) để không báo nhầm `DELETED`/`CLEAN` (`TC-06`), tính `ftHash`/`mtHash` khớp `tools/hash-reference.js`, `diffTrees` 5 trạng thái và `buildDiffTree` cho Diff Viewer.
- `src/fabric-client.js`: kết nối Fabric Gateway (`@hyperledger/fabric-gateway` + `@grpc/grpc-js`) bằng ví `wallet/org1/scanner` (dò thư mục qua `getDirectory` tuần tự `DIR-0001..` + lắng nghe chaincode event vì `listDirectories` chỉ mở cho `admin`/`auditor`), hỗ trợ ví `admin-hang` cho lệnh `capture-baseline`, chuẩn hóa mã lỗi chaincode và `FABRIC_UNAVAILABLE`.
- `src/store.js`, `src/scanner-service.js`, `src/scheduler.js`, `src/http-server.js`, `src/index.js`: lưu cache baseline & hàng đợi `pendingSync` khi Fabric gián đoạn (`TC-15`), lập lịch `node-cron` động theo danh sách thư mục, HTTP API nội bộ (`/health`, `/status`, `/scans`, `/scans/:dirId/trigger`, `/baselines/:dirId/propose`, `/sync`) và CLI (`daemon`, `scan-once`, `capture-baseline`, `sync`).

### Kiểm chứng
- **Đã chạy thật (`daemon/npm test`):** **6/6** bộ test đạt 100%: khớp test vector FTH/MTH, quét và kiểm tra schema trên toàn bộ 200 tệp W1.3 (`TC-01..TC-05`, `TC-16..TC-20`), giả lập lỗi đọc `chmod 000` (`TC-06`), Unicode/thư mục sâu/rỗng/symlink (`TC-23..TC-26`), luồng `captureAndProposeBaseline -> approve -> CLEAN -> TAMPERED -> HTTP API`, và phục hồi offline `pendingSync` (`TC-15`).
- **Đã chạy thật:** `tools/npm run test:hash` (11/11), `tools/npm run validate` (8/8), `chaincode/docsapp/npm test` (1/1), `bash -n network/08-verify-w31.sh`.
- **Chưa chạy thật:** `network/08-verify-w31.sh` (E2E trên container Fabric thật) vì các container Docker hiện chưa khởi động trên máy.

### Việc tiếp theo (Ngày 4, W4.1)
Viết Backend Express API (JWT, RBAC, CRUD thư mục, Baseline, Sự cố, Email/Telegram, SSE, Block Listener, xuất PDF/CSV) tích hợp với Daemon và Chaincode.

---
## Nhật ký 4 - Hoàn thiện hệ thống: Backend (W4.1), Giao diện (W1.2/W4.2), CSDL, Docker Compose (W5.1)

### Mục tiêu
Sau W1.1, W2.1, W3.1 (mạng, chaincode, Daemon), phần còn thiếu để có một hệ thống demo hoàn chỉnh: Backend API, CSDL PostgreSQL 7 bảng, giao diện web 12 màn hình theo thiết kế Stitch, đóng gói Docker Compose. Theo yêu cầu mới, **toàn bộ giao diện, thông báo lỗi của API và báo cáo xuất ra đều bằng tiếng Anh**.

### A. Backend (`backend/`, 3.000 dòng, không dùng web framework)
**Làm gì:** REST API (40 route, xem `docs/api/routes.md`), JWT + RBAC, quản lý người dùng, thư mục, baseline hai người, quét, sự cố, Explorer sổ cái, chứng thực, báo cáo PDF/CSV, SSE thời gian thực, thông báo Telegram/Email, Block Listener tự phục hồi CSDL.
**Làm thế nào và vì sao:**
- **Sổ cái là nguồn sự thật, PostgreSQL chỉ là "read model".** `Projector` nghe sự kiện chaincode, đọc lại đối tượng từ chaincode rồi upsert idempotent vào 7 bảng (`schema.sql`). `POST /api/admin/resync` xóa read model và dựng lại từ sổ cái: đây là cơ chế chống sửa CSDL (test: sửa `verdict` thành CLEAN, xóa incident, resync xong sổ cái ghi đè lại).
- **Phân quyền hai lớp.** Backend kiểm role theo JWT (đọc lại user từ DB mỗi request nên khóa tài khoản có hiệu lực ngay), và chaincode kiểm lại bằng chứng chỉ. Duyệt baseline luôn ký bằng danh tính `auditor` (Org2). Test chứng minh: admin gọi trực tiếp `approveBaseline` bị `FORBIDDEN_ROLE`, danh tính vai auditor nhưng cùng Org với người đề xuất bị `FORBIDDEN_SAME_ORG`.
- **Tác vụ dài (đề xuất baseline, quét tay) chạy nền**: trả `202 {jobId}`, tiến độ qua `/api/jobs/:id` và SSE; giao diện hiện stepper.
- **Hai chế độ sổ cái cùng một giao diện**: `gateway` (Fabric thật, `@hyperledger/fabric-gateway`, giải mã khối qua qscc) và `mock` (chạy **chính file chaincode thật** trong bộ nhớ, giao dịch nguyên tử, mỗi giao dịch một khối có chuỗi băm). Nhờ đó kiểm thử tích hợp được mà không cần Docker.
- **Bảo mật:** scrypt, JWT HS256 (chặn `alg=none`), giới hạn đăng nhập 5 lần/5 phút, CORS chỉ origin tin cậy, header an toàn, giới hạn kích thước body, validate toàn bộ đầu vào, `ALLOWED_ROOTS` giới hạn thư mục có thể đăng ký, CSV chống formula injection, từ chối khởi động nếu `JWT_SECRET` yếu, không trả khóa/băm mật khẩu.
- **Báo cáo PDF** tự viết bộ ghi PDF nhúng font TrueType (Type0/Identity-H), nên tiếng Việt có dấu không lỗi và không cần thư viện ngoài.
- Dùng SQL chuẩn một bộ truy vấn cho cả PostgreSQL và SQLite (`node:sqlite`) để kiểm thử adapter SQL mà không cần Postgres.

### B. Giao diện (`frontend/`, React + Tailwind v4)
12 màn hình bám thiết kế Stitch (token màu, sidebar, header, tag trạng thái luôn kèm biểu tượng và chữ): Sign in, Overview, Monitored directories, Baseline history, Baseline approvals, Scan results, Scan detail + **Diff Viewer** cây thư mục tô màu, Incidents, Incident detail, Attestation lookup, Ledger explorer, User management. Chuông cảnh báo và toast CRITICAL nhận SSE tức thì; nút ghi bị khóa theo role.
Build chính bằng Vite (`npm run build`); thêm `scripts/build.mjs` (esbuild + trình biên dịch Tailwind) để build không cần Vite/internet. `frontend/dist` đã build sẵn để demo ngay.

### C. Đóng gói (`docker-compose.yml`)
postgres + daemon + backend + frontend(nginx, proxy `/api`, SSE không buffer), nối vào mạng `fabric_test` của test-network, gắn `wallet/` và `organizations/` chỉ đọc. Có Dockerfile cho từng dịch vụ, `.env.example`.

### Kiểm chứng (đã chạy thật trong môi trường làm việc)
| Hạng mục | Kết quả |
|---|---|
| Backend `npm test` | **6/6 đạt**: vòng đời đầu-cuối (tạo thư mục, baseline hai người, quét sạch, tấn công timestomp + thêm + xóa, sự cố, báo cáo PDF/CSV, Explorer, dashboard), tự phục hồi CSDL, xác thực/validate/CORS/khóa user, SSE + Telegram + mất kết nối Fabric (503 rồi hồi phục), giải mã khối Fabric |
| Daemon / Chaincode / băm | 5 đạt + 1 bỏ qua, 1/1, 11/11 (không đổi) |
| Giao diện trên Chromium | Luồng đầu-cuối 20 bước (admin và auditor trên 2 trình duyệt): đăng nhập, quét sau tấn công, Diff Viewer, xử lý sự cố, đề xuất và duyệt baseline, chứng thực đúng và sai, Explorer, người dùng; **không có lỗi console hoặc HTTP**; auditor không thấy menu Users |
| PDF | Mở được bằng `pdftotext`/`pdftoppm`, chữ Việt đúng dấu |

### Chưa kiểm chứng (cần Hằng chạy trên máy có Docker, đã ghi trước để không bị bất ngờ)
1. **Chế độ `gateway` với Fabric thật**: kết nối, ký bằng 3 danh tính, nhận sự kiện (`getChaincodeEvents`), `qscc` lấy chiều cao chuỗi/khối. Phần giải mã khối đã test bằng khối tự dựng (số khối, băm, mã giao dịch, MSP người tạo, mã hợp lệ) nhưng **tên hàm và danh sách endorser trong khối thật chưa thử**; nếu lệch, Explorer tự dùng dữ liệu sự kiện đã ghi.
2. **Adapter PostgreSQL thật**: bộ truy vấn đã chạy qua SQLite; cần `npm run migrate` và một lần chạy với Postgres để chắc chắn kiểu dữ liệu (JSONB, TIMESTAMPTZ).
3. **`docker compose up`**: chưa chạy (không có Docker ở đây). Điểm dễ lệch: tên mạng `fabric_test`, đường dẫn `FABRIC_ORGS_DIR`, quyền đọc `wallet/`.
4. **Font biểu tượng**: bản Vite dùng gói `material-symbols`, `@fontsource-*` (cài bằng npm, chạy offline được); chưa build thử vì không có internet ở đây. Bản `build:offline` cần internet một lần để tải font biểu tượng từ Google Fonts.
5. **Telegram/Email thật**: đã test bằng bộ gửi giả; cần token thật để thử.

### Quyết định cần xác nhận
- Giao diện, API, báo cáo bằng tiếng Anh theo yêu cầu; các thông báo gốc của chaincode và log console của Daemon vẫn là tiếng Việt (API bọc lại bằng câu tiếng Anh, giữ bản gốc trong `details.rawMessage`). Nếu muốn dịch cả chaincode thì phải nâng phiên bản chaincode lên v1.2 (đề nghị làm sau demo để không rủi ro).
- Backend ký thay người dùng bằng danh tính Fabric theo role (ví tập trung); người dùng thật được ghi ở `ledger_events.app_user`. Ghi vào mục Hạn chế của báo cáo.
- Tài khoản mặc định `hang.nt/Admin@2026`, `lananh.pt/Auditor@2026` chỉ để demo, đổi trong `.env`.

### Việc cần làm tiếp
Chạy kiểm tra thật theo mục "Chưa kiểm chứng", chụp ảnh các màn hình cho báo cáo (kịch bản demo trong `README.md`), rồi viết báo cáo.
