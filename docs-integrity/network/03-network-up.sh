#!/usr/bin/env bash
# Dựng mạng 2 Org + Fabric CA + CouchDB và tạo channel docschannel.
set -euo pipefail
source "$(dirname "$0")/env.sh"
cd "$TN"
./network.sh down
./network.sh up createChannel -c "$CHANNEL" -ca -s couchdb
echo "=> Mạng đã chạy. Chạy tiếp: ./04-verify-network.sh"
