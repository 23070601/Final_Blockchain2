#!/usr/bin/env bash
# Kiểm tra mạng và lưu bằng chứng vào evidence/ (dùng để chụp/đưa vào báo cáo).
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
source "$HERE/env.sh"
LOG="$HERE/../evidence/verify-network-$(date +%Y%m%d-%H%M%S).log"
mkdir -p "$(dirname "$LOG")"
fail=0
exec > >(tee "$LOG") 2>&1

echo "== 1. Container đang chạy =="
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
for c in orderer.example.com peer0.org1.example.com peer0.org2.example.com ca_org1 ca_org2 ca_orderer couchdb0 couchdb1; do
  if docker ps --format '{{.Names}}' | grep -qx "$c"; then echo "[OK]   $c"; else echo "[FAIL] thiếu container $c"; fail=1; fi
done

peer_env() { # $1 = 1|2
  local org=$1 port; [ "$org" = 1 ] && port=7051 || port=9051
  export CORE_PEER_TLS_ENABLED=true
  export CORE_PEER_LOCALMSPID="Org${org}MSP"
  export CORE_PEER_TLS_ROOTCERT_FILE="$TN/organizations/peerOrganizations/org${org}.example.com/peers/peer0.org${org}.example.com/tls/ca.crt"
  export CORE_PEER_MSPCONFIGPATH="$TN/organizations/peerOrganizations/org${org}.example.com/users/Admin@org${org}.example.com/msp"
  export CORE_PEER_ADDRESS="localhost:$port"
}

for org in 1 2; do
  echo; echo "== 2.$org. Org${org}MSP tham gia channel $CHANNEL =="
  peer_env $org
  if peer channel list 2>&1 | tee /dev/stderr | grep -qx "$CHANNEL"; then echo "[OK]   peer0.org$org đã join $CHANNEL"; else echo "[FAIL] peer0.org$org chưa join $CHANNEL"; fail=1; fi
  peer channel getinfo -c "$CHANNEL" 2>&1 || fail=1
done

echo; echo "== 3. CouchDB (state database) =="
for p in 5984 7984; do
  curl -s -u admin:adminpw "http://localhost:$p/" | jq -c '{port:'$p', couchdb:.couchdb, version:.version}' || fail=1
done

echo; echo "== 4. Fabric CA =="
for p in 7054 8054 9054; do
  curl -sk "https://localhost:$p/cainfo" | jq -c '{port:'$p', CAName:.result.CAName, Version:.result.Version}' || fail=1
done

echo; [ $fail = 0 ] && echo "KẾT QUẢ: ĐẠT - mạng 2 Org hoạt động, channel $CHANNEL sẵn sàng" || echo "KẾT QUẢ: CÓ LỖI - xem các dòng [FAIL]"
echo "Log: $LOG"; exit $fail
