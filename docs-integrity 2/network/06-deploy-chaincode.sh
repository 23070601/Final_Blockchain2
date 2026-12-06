#!/usr/bin/env bash
# Đóng gói, cài đặt, phê duyệt và commit chaincode docsapp lên channel docschannel (W2.1).
# Chính sách chứng thực mặc định: AND('Org1MSP.peer','Org2MSP.peer').
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
source "$HERE/env.sh"

CC_PATH="$(cd "$HERE/../chaincode/docsapp" && pwd)"
CC_VERSION="${CC_VERSION:-1.0}"
CC_SEQUENCE="${CC_SEQUENCE:-1}"
CC_END_POLICY="${CC_END_POLICY:-AND('Org1MSP.peer','Org2MSP.peer')}"

cd "$TN"
./network.sh deployCC \
  -c "$CHANNEL" \
  -ccn "$CC_NAME" \
  -ccp "$CC_PATH" \
  -ccl javascript \
  -ccv "$CC_VERSION" \
  -ccs "$CC_SEQUENCE" \
  -ccep "$CC_END_POLICY"

echo "=> Chaincode '$CC_NAME' v$CC_VERSION (seq $CC_SEQUENCE) đã deploy trên '$CHANNEL'."

