#!/usr/bin/env bash
# Kiểm chứng toàn diện W2.1 trên mạng Fabric thật:
# - Chaincode docsapp đã commit với AND('Org1MSP.peer','Org2MSP.peer') và CouchDB index
# - Thực thi luồng thực bằng 3 danh tính Fabric CA (admin-hang, scanner, auditor-lan)
# - Kiểm tra phân quyền role (chặn admin tự duyệt baseline, chặn admin tự đóng sự cố, chặn auditor tạo thư mục)
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
source "$HERE/env.sh"

WALLET="$HERE/../wallet"
EXAMPLES="$HERE/../docs/examples"
LOG="$HERE/../evidence/verify-w21-$(date +%Y%m%d-%H%M%S).log"
mkdir -p "$(dirname "$LOG")"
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

expect_fail() {
  local label="$1" expected_err="$2" payload="$3"
  local out
  if out="$(invoke_cc "$payload")"; then
    echo "[FAIL] $label: đáng lẽ phải bị từ chối nhưng lại thành công: $out" >&2
    exit 1
  fi
  if echo "$out" | grep -q "$expected_err"; then
    echo "[OK]   $label bị từ chối đúng chuẩn ($expected_err)"
  else
    echo "[FAIL] $label lỗi không như kỳ vọng: $out" >&2
    exit 1
  fi
}

echo "== 1. Kiểm tra chaincode committed & CouchDB indexes =="
export CORE_PEER_TLS_ENABLED=true
export CORE_PEER_LOCALMSPID="Org1MSP"
export CORE_PEER_TLS_ROOTCERT_FILE="$ORG1_TLS"
export CORE_PEER_MSPCONFIGPATH="$TN/organizations/peerOrganizations/org1.example.com/users/Admin@org1.example.com/msp"
export CORE_PEER_ADDRESS="localhost:7051"
peer lifecycle chaincode querycommitted --channelID "$CHANNEL" --name "$CC_NAME"
curl -s -u admin:adminpw "http://localhost:5984/${CHANNEL}_${CC_NAME}/_index" | jq -c '.indexes | map(.name)'

echo
echo "== 2. Tạo thư mục (admin-hang) & test phân quyền (auditor bị chặn) =="
use_identity 2 "org2/auditor-lan"
expect_fail "Auditor tạo thư mục" "FORBIDDEN_ROLE" '{"Args":["createDirectory","Test","/tmp/test","*/5 * * * *","[]"]}'

use_identity 1 "org1/admin-hang"
# Dùng đường dẫn duy nhất theo timestamp để chạy lặp lại được
TEST_PATH="/data/accounting-$(date +%s)"
DIR_OUT="$(invoke_cc "{\"Args\":[\"createDirectory\",\"Hồ sơ kế toán 2026\",\"$TEST_PATH\",\"*/5 * * * *\",\"[\\\"*.tmp\\\"]\"]}")"
echo "$DIR_OUT"
DIR_ID="$(echo "$DIR_OUT" | sed -n 's/.*\(DIR-[0-9]\{4\}\).*/\1/p' | head -1)"
echo "[OK]   Đã tạo thư mục $DIR_ID ($TEST_PATH)"

echo
echo "== 3. Quy trình Baseline 2 người + Chunking + Hash verification =="
ENTRIES_COMPACT="$(jq -c '.entries' "$EXAMPLES/baseline-chunk.json")"
FTH="$(jq -r '.ftHash' "$EXAMPLES/baseline.json")"
MTH="$(jq -r '.mtHash' "$EXAMPLES/baseline.json")"

invoke_cc "{\"Args\":[\"beginBaseline\",\"$DIR_ID\",\"200\"]}" >/dev/null
echo "[OK]   beginBaseline v1"
invoke_cc "$(jq -cn --arg d "$DIR_ID" --arg e "$ENTRIES_COMPACT" '{Args:["putBaselineChunk",$d,"1","0",$e]}')" >/dev/null
echo "[OK]   putBaselineChunk chunk 0 (4 entries)"
invoke_cc "{\"Args\":[\"submitBaseline\",\"$DIR_ID\",\"1\",\"4\",\"$FTH\",\"$MTH\"]}" >/dev/null
echo "[OK]   submitBaseline -> PROPOSED (chaincode tự tính lại FTH/MTH khớp 100%)"

# T-case: Admin tự duyệt baseline -> FORBIDDEN_ROLE
expect_fail "Admin tự duyệt baseline" "FORBIDDEN_ROLE" "{\"Args\":[\"approveBaseline\",\"$DIR_ID\",\"1\",\"Tự duyệt\"]}"

# Auditor duyệt -> APPROVED
use_identity 2 "org2/auditor-lan"
invoke_cc "{\"Args\":[\"approveBaseline\",\"$DIR_ID\",\"1\",\"Đã đối chiếu bản gốc\"]}" >/dev/null
echo "[OK]   Auditor (Org2MSP) đã duyệt baseline v1 -> APPROVED"

echo
echo "== 4. Scanner ghi ScanResult TAMPERED & tự mở Incident =="
TS_SUFFIX="$(date +%Y%m%d%H%M%S)"
SCAN_ID="SCAN-${DIR_ID}-${TS_SUFFIX}"
INC_ID="INC-${SCAN_ID}"
SCAN_HEADER="$(jq -c --arg d "$DIR_ID" --arg s "$SCAN_ID" '.dirId=$d | .scanId=$s | .baselineVersion=1' "$EXAMPLES/scan-result.json")"
FINDINGS_COMPACT="$(jq -c '.findings' "$EXAMPLES/scan-findings-chunk.json")"

use_identity 1 "org1/scanner"
invoke_cc "$(jq -cn --arg s "$SCAN_ID" --arg d "$DIR_ID" --arg h "$SCAN_HEADER" '{Args:["submitScanResult",$s,$d,$h]}')" >/dev/null
echo "[OK]   submitScanResult $SCAN_ID (TAMPERED)"
invoke_cc "$(jq -cn --arg s "$SCAN_ID" --arg f "$FINDINGS_COMPACT" '{Args:["putScanFindingsChunk",$s,"0",$f]}')" >/dev/null
echo "[OK]   putScanFindingsChunk chunk 0 (3 findings)"
invoke_cc "{\"Args\":[\"finalizeScan\",\"$SCAN_ID\"]}" >/dev/null
echo "[OK]   finalizeScan -> tự mở sự cố $INC_ID (CRITICAL)"

echo
echo "== 5. Vòng đời sự cố (Admin xử lý -> Auditor đóng) =="
use_identity 1 "org1/admin-hang"
invoke_cc "{\"Args\":[\"acknowledgeIncident\",\"$INC_ID\"]}" >/dev/null
echo "[OK]   Admin acknowledgeIncident -> ACKNOWLEDGED"
invoke_cc "{\"Args\":[\"resolveIncident\",\"$INC_ID\",\"Đã khôi phục hồ sơ từ bản sao lưu\"]}" >/dev/null
echo "[OK]   Admin resolveIncident -> RESOLVED"
expect_fail "Admin tự đóng sự cố" "FORBIDDEN_ROLE" "{\"Args\":[\"closeIncident\",\"$INC_ID\",\"Tự đóng\"]}"

use_identity 2 "org2/auditor-lan"
invoke_cc "{\"Args\":[\"closeIncident\",\"$INC_ID\",\"Kiểm toán xác nhận đã khắc phục\"]}" >/dev/null
echo "[OK]   Auditor (Org2MSP) closeIncident -> CLOSED"

echo
echo "== 6. Truy vấn CouchDB rich query, getHistory & verifyAttestation =="
echo "listIncidents(CLOSED):"
query_cc '{"Args":["listIncidents","CLOSED"]}' | jq -c 'map({incidentId, status, severity})'
echo "getHistory(base~${DIR_ID}~1):"
query_cc "{\"Args\":[\"getHistory\",\"base~${DIR_ID}~1\"]}" | jq -c 'map(.value.status)'
echo "verifyAttestation:"
query_cc "{\"Args\":[\"verifyAttestation\",\"$DIR_ID\",\"$FTH\"]}" | jq -c .

echo
echo "KẾT QUẢ: ĐẠT - Chaincode docsapp hoạt động đầy đủ trên $CHANNEL với 3 danh tính Fabric CA."
echo "Log: $LOG"

