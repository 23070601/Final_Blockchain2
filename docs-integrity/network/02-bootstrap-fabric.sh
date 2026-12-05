#!/usr/bin/env bash
# Tải fabric-samples + binary + docker image (bỏ qua nếu đã có từ buổi thực hành 1).
set -euo pipefail
source "$(dirname "$0")/env.sh"
if [ -x "$FABRIC_SAMPLES/bin/peer" ] && [ -d "$TN" ]; then
  echo "Đã có fabric-samples tại $FABRIC_SAMPLES"; "$FABRIC_SAMPLES/bin/peer" version | head -3; exit 0
fi
cd "$(dirname "$FABRIC_SAMPLES")"
curl -sSLO https://raw.githubusercontent.com/hyperledger/fabric/main/scripts/install-fabric.sh
chmod +x install-fabric.sh
./install-fabric.sh --fabric-version "$FABRIC_VERSION" docker samples binary
