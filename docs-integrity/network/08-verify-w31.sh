#!/usr/bin/env bash
# Kiểm chứng End-to-End W3.1: Daemon Crypto Worker kết nối Fabric Gateway thật trên channel docschannel.
# Luồng kiểm chứng:
# 1. Tạo bản sao bộ dữ liệu W1.3 (200 tệp)
# 2. Admin đăng ký thư mục -> Daemon chạy capture-baseline (chunking -> PROPOSED)
# 3. Auditor duyệt baseline -> APPROVED
# 4. Daemon scan-once -> CLEAN (200 tệp, ghi ScanResult lên Fabric)
# 5. Giả lập tấn công (sửa nội dung giữ nguyên mtime, thêm file, xóa file) -> Daemon scan-once -> TAMPERED + tự mở Incident
# 6. Truy vấn lại ScanResult & Incident trên Fabric để đối chiếu
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
source "$HERE/env.sh"

WALLET="$HERE/../wallet"
DAEMON_DIR="$HERE/../daemon"
DATASET_SRC="$HERE/../datasets/baseline-200"
LOG="$HERE/../evidence/verify-w31-$(date +%Y%m%d-%H%M%S).log"
WORK_TMP="$(mktemp -d "${TMPDIR:-/tmp}/w31-e2e-XXXXXX")"
mkdir -p "$(dirname "$LOG")"

cleanup() {
  rm -rf "$WORK_TMP"
}
trap cleanup EXIT

exec > >(tee "$LOG") 2>&1

ORG1_TLS="$TN/organizations/peerOrganizations/org1.example.com/peers/peer0.org1.example.com/tls/ca.crt"
ORG2_TLS="$TN/organizations/peerOrganizations/org2.example.com/peers/peer0.org2.example.com/tls/ca.crt"
ORDERER_TLS="$TN/organizations/ordererOrganizations/example.com/orderers/orderer.example.com/msp/tlscacerts/tlsca.example.com-cert.pem"

use_identity() {
  local org="$1" id_rel="$2"
  if [ "$org" = 1 ]; then
    export CORE_PEER_LOCALMSPID="Org1MSP"
    export CORE_PEER_TLS_ROOTCERT_FILE="$ORG1_TLS"
    export CORE_PEER_ADDRESS="localhost:7051"
  else
    export CORE_PEER_LOCALMSPID="Org2MSP"
    export CORE_PEER_TLS_ROOTCERT_FILE="$ORG2_TLS"
    export CORE_PEER_ADDRESS="localhost:9051"
  fi
  export CORE_PEER_TLS_ENABLED=true
  export CORE_PEER_MSPCONFIGPATH="$WALLET/$id_rel/msp"
}

invoke_cc() {
  local payload="$1"
  peer chaincode invoke \
    -o localhost:7050 \
    --ordererTLSHostnameOverride orderer.example.com \
    --tls --cafile "$ORDERER_TLS" \
    -C "$CHANNEL" -n "$CC_NAME" \
    --peerAddresses localhost:7051 --tlsRootCertFiles "$ORG1_TLS" \
    --peerAddresses localhost:9051 --tlsRootCertFiles "$ORG2_TLS" \
    --waitForEvent \
    -c "$payload" 2>&1
}

query_cc() {
  local payload="$1"
  peer chaincode query -C "$CHANNEL" -n "$CC_NAME" -c "$payload" 2>&1
}

echo "== 1. Chuẩn bị bản sao bộ dữ liệu W1.3 (200 tệp) =="
if [ ! -d "$DATASET_SRC" ]; then
  node "$HERE/../tools/generate-w13-dataset.js" "$DATASET_SRC"
fi
cp -R "$DATASET_SRC" "$WORK_TMP/accounting"
echo "[OK]   Đã sao chép 200 tệp tới $WORK_TMP/accounting"

echo
echo "== 2. Admin đăng ký thư mục & Daemon chụp baseline (PROPOSED) =="
use_identity 1 "org1/admin-hang"
DIR_OUT="$(invoke_cc "{\"Args\":[\"createDirectory\",\"W3.1 E2E 200 Files\",\"$WORK_TMP/accounting\",\"*/5 * * * *\",\"[\\\"*.tmp\\\"]\"]}")"
DIR_ID="$(echo "$DIR_OUT" | sed -n 's/.*\(DIR-[0-9]\{4\}\).*/\1/p' | head -1)"
echo "[OK]   Đã tạo thư mục $DIR_ID"

export PEER_TLS_CERT_PATH="$ORG1_TLS"
export STATE_DIR="$WORK_TMP/daemon-state"
cd "$DAEMON_DIR"

CAP_OUT="$(node src/index.js capture-baseline "$DIR_ID" 100)"
echo "$CAP_OUT" | jq -c '{dirId: .baseline.dirId, version: .baseline.version, status: .baseline.status, fileCount: .fileCount, ftHash: .baseline.ftHash}'

echo
echo "== 3. Auditor phê duyệt baseline -> APPROVED =="
use_identity 2 "org2/auditor-lan"
invoke_cc "{\"Args\":[\"approveBaseline\",\"$DIR_ID\",\"1\",\"Duyệt baseline 200 tệp cho kiểm thử W3.1\"]}" >/dev/null
echo "[OK]   Đã duyệt baseline v1 cho $DIR_ID"

echo
echo "== 4. Daemon quét lần 1 (sạch) -> CLEAN =="
SCAN1_OUT="$(node src/index.js scan-once "$DIR_ID")"
echo "$SCAN1_OUT" | jq -c '{scanId, verdict, fabricStatus, filesScanned, txId}'
[ "$(echo "$SCAN1_OUT" | jq -r '.verdict')" = "CLEAN" ]
[ "$(echo "$SCAN1_OUT" | jq -r '.fabricStatus')" = "COMMITTED" ]

echo
echo "== 5. Giả lập tấn công (sửa HD001 giữ mtime, thêm extra-sample, xóa PC001) & quét lần 2 =="
HD1="$WORK_TMP/accounting/set-01/01-invoices/HD001.csv"
MTIME_REF="$WORK_TMP/mtime-ref"
touch -r "$HD1" "$MTIME_REF"
sed 's/11519200/11519201/' "$HD1" > "$HD1.new" && mv "$HD1.new" "$HD1"
touch -r "$MTIME_REF" "$HD1"
printf 'a,b\n1,2\n' > "$WORK_TMP/accounting/set-01/01-invoices/extra-sample.csv"
rm -f "$WORK_TMP/accounting/set-01/02-vouchers/payments/PC001.csv"

SCAN2_OUT="$(node src/index.js scan-once "$DIR_ID")"
echo "$SCAN2_OUT" | jq -c '{scanId, verdict, fabricStatus, summary, incidentId, txId}'
[ "$(echo "$SCAN2_OUT" | jq -r '.verdict')" = "TAMPERED" ]
[ "$(echo "$SCAN2_OUT" | jq -r '.fabricStatus')" = "COMMITTED" ]

SCAN2_ID="$(echo "$SCAN2_OUT" | jq -r '.scanId')"
INC2_ID="$(echo "$SCAN2_OUT" | jq -r '.incidentId')"

echo
echo "== 6. Đối chiếu dữ liệu đã ghi trên Fabric ledger =="
use_identity 1 "org1/admin-hang"
echo "getScanResult($SCAN2_ID):"
query_cc "{\"Args\":[\"getScanResult\",\"$SCAN2_ID\"]}" | jq -c '{scanId, verdict, summary, incidentId}'
echo "getIncident($INC2_ID):"
query_cc "{\"Args\":[\"getIncident\",\"$INC2_ID\"]}" | jq -c '{incidentId, severity, status, findingCount}'

echo
echo "KẾT QUẢ: ĐẠT - Daemon Crypto Worker W3.1 hoạt động đầy đủ end-to-end với Fabric Gateway."
echo "Log: $LOG"
