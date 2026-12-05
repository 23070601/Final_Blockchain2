# Đặc tả băm FTH / MTH (chuẩn chung cho Daemon và Chaincode)

Bản cài đặt tham chiếu: `tools/hash-reference.js`. Test: `node tools/hash-selftest.js` (11 ca).
Mọi thành phần (Daemon W3.1, Chaincode W2.1) phải ra kết quả **giống hệt** bản tham chiếu.

## 1. Đầu vào của mỗi tệp
| Trường | Cách tính |
|---|---|
| `path` | Tương đối so với thư mục gốc, dấu `/`, chuẩn hóa Unicode **NFC**, không có `./` đầu |
| `sha256` | SHA-256 nội dung, **băm theo luồng** (`createReadStream`), hex thường |
| `size`, `mtimeMs` | `fs.stat`; `mtimeMs = Math.floor(stat.mtimeMs)` (số nguyên ms) |
| `mth` | `SHA256(path + "\n" + String(mtimeMs))` |

Symlink **không** được theo (bỏ qua). Thư mục rỗng không có nút riêng trong danh sách tệp.

## 2. Cây Merkle (FTH và MTH)
Cùng một cấu trúc cây, khác giá trị ở lá: FTH dùng `sha256`, MTH dùng `mth`.
```
leaf(name, v)  = SHA256("F\n" + JSON.stringify([name, v]))
dir(children)  = SHA256("D\n" + JSON.stringify(children))      // children = [[kind, name, hash], ...]
kind ∈ {"F","D"}; children sắp xếp theo name (so sánh byte UTF-8)
root = dir(thư mục gốc)      // thư mục rỗng: SHA256("D\n[]")
```
- Tiền tố `F\n` / `D\n` (domain separation) ngăn nhầm lẫn lá với nút trong.
- Dùng `JSON.stringify` để mã hóa danh sách, tránh nhập nhằng khi tên tệp chứa `:` hoặc xuống dòng.
- `ftHash` đổi nếu nội dung/tên/cấu trúc đổi. `mtHash` đổi nếu mtime hoặc cấu trúc đổi.
- Đối chiếu nhanh: `ftHash` và `mtHash` đều trùng baseline APPROVED => `CLEAN`, bỏ qua diff chi tiết.

## 3. Ma trận phân loại (so khớp baseline và hiện tại, theo từng đường dẫn)
| Trạng thái | Điều kiện | Mức độ | Ghi chú |
|---|---|---|---|
| UNCHANGED | `sha256` giống, `mth` giống | - | Chỉ đếm, không lưu finding |
| MODIFIED | `sha256` khác | HIGH | Nếu `mth` giống (mtime y nguyên) => `mtimeForged=true`, **CRITICAL** |
| TIMESTOMPED | `sha256` giống, `mth` khác | HIGH nếu mtime lùi, MEDIUM nếu tiến | Nội dung nguyên vẹn nhưng metadata bị can thiệp |
| ADDED | Có hiện tại, không có baseline | HIGH | |
| DELETED | Có baseline, không có hiện tại | HIGH | |

Điểm cần chốt với nhóm: mình định nghĩa "timestomp kinh điển" (sửa nội dung rồi lùi mtime về cũ) là
**MODIFIED + mtimeForged + CRITICAL**, vì SHA-256 vẫn bắt được nội dung đổi; còn nhãn **TIMESTOMPED** dành cho
trường hợp chỉ mtime bị đổi. Hai trường hợp này đều có trong bộ test (ca 3 và ca 4).

## 4. Vì sao có thêm MTH nếu SHA-256 đã bắt được sửa nội dung?
1. Phân biệt được ý đồ: mtime bị lùi về cũ trong khi nội dung đổi là dấu hiệu che giấu có chủ đích (CRITICAL).
2. Phát hiện can thiệp metadata mà nội dung không đổi (TIMESTOMPED).
3. Cho phép quét nhanh: so `mtHash` rẻ hơn băm lại nội dung khi chỉ cần xác nhận không có thay đổi mtime.
