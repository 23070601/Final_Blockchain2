#!/usr/bin/env bash
# Đăng ký và cấp chứng chỉ số (ecert có thuộc tính role) qua Fabric CA cho W2.1:
# - Org1MSP (Security Org): admin-hang (role=admin), scanner (role=scanner)
# - Org2MSP (Audit Org):    auditor-lan (role=auditor)
# Lưu MSP vào wallet/ để Daemon, Backend và CLI sử dụng.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
source "$HERE/env.sh"

WALLET="$HERE/../wallet"
mkdir -p "$WALLET/org1" "$WALLET/org2"

register_if_needed() {
  local ca_name="$1" tls_cert="$2" id_name="$3" id_secret="$4" id_type="$5" id_attrs="$6"
  local out
  if out="$(fabric-ca-client register \
      --caname "$ca_name" \
      --id.name "$id_name" \
      --id.secret "$id_secret" \
      --id.type "$id_type" \
      --id.attrs "$id_attrs" \
      --tls.certfiles "$tls_cert" 2>&1)"; then
    echo "[OK]   Đã đăng ký '$id_name' ($id_attrs) trên $ca_name"
  elif echo "$out" | grep -q "is already registered"; then
    echo "[SKIP] '$id_name' đã được đăng ký trước đó trên $ca_name"
  else
    echo "$out" >&2
    return 1
  fi
}

enroll_identity() {
  local ca_url="$1" ca_name="$2" tls_cert="$3" id_name="$4" id_secret="$5" org_msp_cfg="$6" dest_msp="$7"
  rm -rf "$dest_msp"
  mkdir -p "$dest_msp"
  fabric-ca-client enroll \
    -u "https://${id_name}:${id_secret}@${ca_url}" \
    --caname "$ca_name" \
    -M "$dest_msp" \
    --enrollment.attrs "role,hf.EnrollmentID" \
    --tls.certfiles "$tls_cert" >/dev/null
  cp "$org_msp_cfg" "$dest_msp/config.yaml"
  echo "[OK]   Đã cấp MSP cho '$id_name' -> $dest_msp"
}

echo "== 1. Đăng ký và cấp chứng chỉ Org1MSP (ca-org1:7054) =="
ORG1_DIR="$TN/organizations/peerOrganizations/org1.example.com"
ORG1_TLS="$TN/organizations/fabric-ca/org1/ca-cert.pem"
export FABRIC_CA_CLIENT_HOME="$ORG1_DIR"

register_if_needed "ca-org1" "$ORG1_TLS" "admin-hang" "adminhangpw" "client" "role=admin:ecert"
register_if_needed "ca-org1" "$ORG1_TLS" "scanner"    "scannerpw"   "client" "role=scanner:ecert"

enroll_identity "localhost:7054" "ca-org1" "$ORG1_TLS" "admin-hang" "adminhangpw" "$ORG1_DIR/msp/config.yaml" "$WALLET/org1/admin-hang/msp"
enroll_identity "localhost:7054" "ca-org1" "$ORG1_TLS" "scanner"    "scannerpw"   "$ORG1_DIR/msp/config.yaml" "$WALLET/org1/scanner/msp"

echo
echo "== 2. Đăng ký và cấp chứng chỉ Org2MSP (ca-org2:8054) =="
ORG2_DIR="$TN/organizations/peerOrganizations/org2.example.com"
ORG2_TLS="$TN/organizations/fabric-ca/org2/ca-cert.pem"
export FABRIC_CA_CLIENT_HOME="$ORG2_DIR"

register_if_needed "ca-org2" "$ORG2_TLS" "auditor-lan" "auditorlanpw" "client" "role=auditor:ecert"

enroll_identity "localhost:8054" "ca-org2" "$ORG2_TLS" "auditor-lan" "auditorlanpw" "$ORG2_DIR/msp/config.yaml" "$WALLET/org2/auditor-lan/msp"

echo
echo "== 3. Xác minh thuộc tính role trong ecert =="
for pair in \
  "org1/admin-hang:admin" \
  "org1/scanner:scanner" \
  "org2/auditor-lan:auditor"; do
  rel="${pair%%:*}"
  expected="${pair##*:}"
  cert="$WALLET/$rel/msp/signcerts/cert.pem"
  if [ ! -f "$cert" ]; then
    echo "[FAIL] Thiếu cert $cert" >&2; exit 1
  fi
  # Extension 1.2.3.4.5.6.7.8.1 chứa JSON attributes của Fabric CA trong ecert
  if openssl x509 -in "$cert" -noout -text | grep -q "\"role\":\"$expected\""; then
    echo "[OK]   $rel -> ecert chứa role=$expected"
  else
    echo "[FAIL] $rel không thấy role=$expected trong ecert" >&2
    openssl x509 -in "$cert" -noout -text | tail -n 20 >&2
    exit 1
  fi
done

echo
echo "KẾT QUẢ: ĐẠT - Đã cấp đầy đủ danh tính Fabric CA (admin-hang, scanner, auditor-lan)."

