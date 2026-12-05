#!/usr/bin/env bash
# Kiểm tra môi trường trước khi dựng mạng.
set -uo pipefail
ok=1
check() { if command -v "$1" >/dev/null 2>&1; then printf '[OK]   %-16s %s\n' "$1" "$($2 2>&1 | head -1)"; else printf '[MISS] %s\n' "$1"; ok=0; fi; }
check docker  "docker --version"
check git     "git --version"
check curl    "curl --version"
check node    "node -v"
check npm     "npm -v"
check jq      "jq --version"
docker compose version >/dev/null 2>&1 && echo "[OK]   docker compose  $(docker compose version | head -1)" || { echo "[MISS] docker compose v2"; ok=0; }
docker info >/dev/null 2>&1 && echo "[OK]   docker daemon đang chạy" || { echo "[FAIL] docker daemon chưa chạy"; ok=0; }
[ "$ok" = 1 ] && echo "=> Môi trường sẵn sàng." || { echo "=> Thiếu thành phần, cài đặt rồi chạy lại."; exit 1; }
