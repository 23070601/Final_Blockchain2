#!/usr/bin/env bash
# Cấu hình chung cho các script dựng mạng. Có thể ghi đè bằng biến môi trường.
if [ -z "${FABRIC_SAMPLES:-}" ]; then
  if [ -d "$HOME/fabric-samples" ]; then FABRIC_SAMPLES="$HOME/fabric-samples"
  elif [ -d "$HOME/fabric/fabric-samples" ]; then FABRIC_SAMPLES="$HOME/fabric/fabric-samples"
  else FABRIC_SAMPLES="$HOME/fabric-samples"; fi
fi
export FABRIC_SAMPLES
export FABRIC_VERSION="${FABRIC_VERSION:-2.5.9}"   # Fabric 2.5 LTS - đổi nếu bản này không tải được
export CHANNEL="${CHANNEL:-docschannel}"
export CC_NAME="${CC_NAME:-docsapp}"
export TN="$FABRIC_SAMPLES/test-network"
export PATH="$FABRIC_SAMPLES/bin:$PATH"
export FABRIC_CFG_PATH="$FABRIC_SAMPLES/config"
# Ánh xạ tổ chức: Org1MSP = Security Org (Admin, Scanner) | Org2MSP = Audit Org (Auditor)
