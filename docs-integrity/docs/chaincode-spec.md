# Đặc tả Chaincode `docsapp` (chốt ở W1.1, cài đặt ở W2.1)

Ngôn ngữ: JavaScript (`fabric-contract-api`), cùng stack với buổi thực hành 1. Channel `docschannel`.
Chính sách chứng thực: `AND('Org1MSP.peer','Org2MSP.peer')` (mọi ghi đều cần cả hai tổ chức ký).

## 1. Tổ chức và vai trò
| Tổ chức | MSP | Tên nghiệp vụ | Định danh (Fabric CA) | Thuộc tính `role` (ecert) |
|---|---|---|---|---|
| Org1 | Org1MSP | Security Org | `admin-*` | `admin` |
| Org1 | Org1MSP | Security Org | `scanner` (tài khoản dịch vụ của Daemon) | `scanner` |
| Org2 | Org2MSP | Audit Org | `auditor-*` | `auditor` |

Chaincode kiểm tra **cả MSP lẫn thuộc tính role** bằng `ctx.clientIdentity` (`getMSPID()`, `getAttributeValue('role')`).
Đây là lớp phòng thủ cuối: dù Backend/PostgreSQL bị sửa, chaincode vẫn từ chối thao tác sai quyền.

## 2. Khóa World State (composite key qua `stub.createCompositeKey`)
| Đối tượng | Khóa | Schema |
|---|---|---|
| Thư mục | `dir~{dirId}` | directory.schema.json |
| Baseline header | `base~{dirId}~{version}` | baseline.schema.json |
| Baseline chunk | `bchunk~{dirId}~{version}~{chunkNo}` | baseline-chunk.schema.json |
| Kết quả quét | `scan~{dirId}~{scanId}` | scan-result.schema.json |
| Findings chunk | `sfind~{scanId}~{chunkNo}` | scan-findings-chunk.schema.json |
| Sự cố | `inc~{incidentId}` | incident.schema.json |
| Bộ đếm | `seq~dir` | số nguyên, sinh `DIR-0001`... |

Thời gian dùng `stub.getTxTimestamp()` (xác định, giống nhau trên mọi peer). **Không** dùng `Date.now()`
vì các peer sẽ ra giá trị khác nhau và giao dịch bị từ chối do read/write set không khớp.

## 3. Danh sách hàm
Loại: **S** = submit (ghi sổ cái), **E** = evaluate (chỉ đọc).

### Thư mục
| Hàm | Loại | Quyền | Tiền điều kiện | Sự kiện |
|---|---|---|---|---|
| `createDirectory(name, path, scanCron, excludeJson)` | S | admin | path chưa tồn tại | `DirectoryCreated` |
| `updateDirectory(dirId, patchJson)` | S | admin | tồn tại | `DirectoryUpdated` |
| `getDirectory(dirId)` | E | admin, auditor, scanner | | |
| `listDirectories()` | E | admin, auditor | | |

### Baseline (Quy tắc hai người)
| Hàm | Loại | Quyền | Tiền điều kiện / logic | Sự kiện |
|---|---|---|---|---|
| `beginBaseline(dirId, chunkSize)` | S | admin | tạo header `DRAFT`, `version = latest+1`; không có DRAFT/PROPOSED khác | |
| `putBaselineChunk(dirId, version, chunkNo, entriesJson)` | S | admin | header `DRAFT`; `entries <= chunkSize`; entry đúng schema, `path` không trùng | |
| `submitBaseline(dirId, version, fileCount, ftHash, mtHash)` | S | admin | đủ chunk liên tục `0..n-1`; **chaincode tính lại FTH/MTH từ các chunk và so với giá trị khai báo**; `DRAFT -> PROPOSED` | `BaselineProposed` |
| `approveBaseline(dirId, version, note)` | S | **auditor** | `PROPOSED`; **MSP người duyệt khác MSP người đề xuất**; baseline APPROVED cũ -> `SUPERSEDED`; cập nhật `activeBaselineVersion` | `BaselineApproved` |
| `rejectBaseline(dirId, version, note)` | S | **auditor** | `PROPOSED`; `note` bắt buộc | `BaselineRejected` |
| `getBaseline(dirId, version)` / `getBaselineChunk(...)` / `getActiveBaseline(dirId)` | E | admin, auditor, scanner | | |

Admin gọi `approveBaseline` bị từ chối hai lần: sai role (không phải auditor) và cùng MSP với người đề xuất.

### Kết quả quét (Daemon)
| Hàm | Loại | Quyền | Logic | Sự kiện |
|---|---|---|---|---|
| `submitScanResult(scanId, dirId, headerJson)` | S | **scanner** | có baseline APPROVED; `baselineVersion` khớp bản đang active; `scanId` chưa tồn tại (chống ghi đè/lặp) | `ScanCompleted` |
| `putScanFindingsChunk(scanId, chunkNo, findingsJson)` | S | **scanner** | header tồn tại, chưa "đóng"; đủ schema | |
| `finalizeScan(scanId)` | S | **scanner** | đủ chunk; nếu `verdict=TAMPERED` thì **tự tạo incident** `OPEN` (mức = findings nặng nhất) | `IncidentOpened` |
| `getScanResult(scanId)` / `getScanFindings(scanId, chunkNo)` / `listScanResults(dirId, limit)` | E | admin, auditor | | |

Scanner không có quyền sửa baseline, thư mục hay sự cố: tuân theo ma trận "chỉ đọc lịch và ghi ScanResult".

### Sự cố (OPEN -> ACKNOWLEDGED -> RESOLVED -> CLOSED)
| Hàm | Loại | Quyền | Chuyển trạng thái | Sự kiện |
|---|---|---|---|---|
| `acknowledgeIncident(incidentId)` | S | admin | OPEN -> ACKNOWLEDGED | `IncidentUpdated` |
| `resolveIncident(incidentId, note)` | S | admin | ACKNOWLEDGED -> RESOLVED, `note` bắt buộc | `IncidentUpdated` |
| `closeIncident(incidentId, note)` | S | **auditor** | RESOLVED -> CLOSED | `IncidentUpdated` |
| `getIncident(id)` / `listIncidents(status)` | E | admin, auditor | rich query CouchDB theo `status` | |

Người xử lý (admin) và người đóng (auditor) khác tổ chức: sự cố không thể tự xử lý rồi tự đóng.

### Kiểm toán / chứng thực
| Hàm | Loại | Quyền | Mô tả |
|---|---|---|---|
| `getHistory(key)` | E | admin, auditor | `getHistoryForKey`, trả `txId`, thời điểm, giá trị, `isDelete` |
| `verifyAttestation(dirId, ftHash)` | E | admin, auditor | So `ftHash` với baseline APPROVED; trả `verified`, phiên bản, người duyệt, thời điểm |

## 4. Mã lỗi (ném `Error` với tiền tố, Backend ánh xạ sang HTTP)
`FORBIDDEN_ROLE` (403), `FORBIDDEN_SAME_ORG` (403), `NOT_FOUND` (404), `ALREADY_EXISTS` (409),
`INVALID_STATE` (409), `INVALID_ARGUMENT` (400), `HASH_MISMATCH` (409), `CHUNK_INCOMPLETE` (409).

## 5. Chunking
- Mặc định `chunkSize = 200` mục/chunk (khoảng 50 KB). 5.000 tệp = 25 giao dịch `putBaselineChunk`.
- Lý do: tránh một giao dịch quá lớn làm tăng độ trễ và thất bại khi commit; đo lại ở W5.4/W6.1 để chốt số.
- Mỗi chunk độc lập nên có thể gửi tuần tự với thử lại; `submitBaseline` chặn baseline thiếu hoặc bị chèn chunk.

## 6. Sự kiện cho Block Listener (tự phục hồi PostgreSQL)
Payload JSON: `{ event, key, txTimestamp, actor }` + trường riêng (`dirId`, `version`, `scanId`, `incidentId`).
Listener đọc theo khối và dựng lại 7 bảng PostgreSQL nếu dữ liệu off-chain bị xóa.

## 7. Chỉ mục CouchDB (cài ở W2.1, thư mục `META-INF/statedb/couchdb/indexes/`)
`indexIncidentStatus` (`docType`, `status`), `indexBaselineStatus` (`docType`, `dirId`, `status`),
`indexScanDir` (`docType`, `dirId`, `startedAt`).
