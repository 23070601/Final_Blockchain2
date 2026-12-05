# Hệ thống lưu trữ & giám sát toàn vẹn hồ sơ chống giả mạo (Hyperledger Fabric)
Đề tài 5, môn Blockchain và Công nghệ tài chính. Mã nguồn do TV1 (Lead Dev) phụ trách.

## Trạng thái
| Ngày | Mã việc | Nội dung | Trạng thái |
|---|---|---|---|
| 1 | W1.1 | Mạng Fabric 2 Org + CA + CouchDB + channel `docschannel`; chốt JSON và OpenAPI | **Đạt** (đã kiểm chứng trên Docker; log trong `evidence/verify-network-*.log`) |
| 2 | W2.1 | Fabric CA identities + Chaincode DocsApp | **Đạt** (`docsapp` v1.1 seq 2 deploy trên `docschannel`; log `evidence/verify-w21-*.log`) |
| 3 | W3.1 | Daemon Crypto Worker (Node.js) | **Đạt** (`daemon/`, 6/6 kiểm thử đơn vị & tích hợp; script E2E `network/08-verify-w31.sh`) |

## Ánh xạ tổ chức
`Org1MSP` = Security Org (Admin, Scanner) và `Org2MSP` = Audit Org (Auditor). Dùng nguyên Org1/Org2 của
`fabric-samples/test-network` để khớp buổi thực hành 1; tên nghiệp vụ chỉ nằm ở tầng ứng dụng.

## Dựng mạng (Linux hoặc WSL2, cần Docker)
```bash
cd network
./01-prereq-check.sh        # kiểm tra Docker, Node, Git, curl, jq
./02-bootstrap-fabric.sh    # tải fabric-samples nếu chưa có (bỏ qua nếu đã có)
./03-network-up.sh          # up createChannel -c docschannel -ca -s couchdb
./04-verify-network.sh      # kiểm tra và lưu log vào evidence/
./05-enroll-identities.sh   # cấp ecert admin-hang, scanner, auditor-lan qua Fabric CA
./06-deploy-chaincode.sh    # deploy chaincode docsapp với AND('Org1MSP.peer','Org2MSP.peer')
./07-verify-w21.sh          # kiểm chứng toàn bộ luồng on-chain bằng 3 danh tính CA
./08-verify-w31.sh          # kiểm chứng E2E Daemon W3.1 trên bộ dữ liệu 200 tệp W1.3
./99-network-down.sh        # dọn mạng
```
Mặc định `FABRIC_SAMPLES=$HOME/fabric-samples` (đổi bằng biến môi trường cùng tên).

## Kiểm tra đặc tả (không cần Docker)
```bash
cd tools && npm install
npm run test:hash       # 11 ca: băm FTH/MTH và ma trận 5 trạng thái
npm run make:examples   # sinh lại docs/examples bằng hash thật
npm run validate        # kiểm schema, ví dụ, OpenAPI
```

## Tài liệu
- `docs/WORKLOG.md`: tường trình làm gì, làm thế nào, phương pháp gì
- `docs/hash-spec.md`: chuẩn băm FTH/MTH và ma trận phân loại
- `docs/chaincode-spec.md`: hàm, quyền, khóa state, sự kiện, mã lỗi
- `docs/schemas/`, `docs/examples/`: JSON Schema và dữ liệu mẫu
- `docs/api/openapi.yaml`: đặc tả REST API (OpenAPI 3.0.3)
