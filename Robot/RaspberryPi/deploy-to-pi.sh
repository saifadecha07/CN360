#!/usr/bin/env bash
# Build UI/dist locally and deploy the VEIL server + UI to a running Raspberry Pi.
# Usage: bash Robot/RaspberryPi/deploy-to-pi.sh [user@host]
set -euo pipefail

TARGET="${1:-pi@veil.local}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

echo "[1/3] Building VEIL 3D VR Cockpit (UI/dist)..."
(cd "$ROOT/UI" && npm run build)

echo "[2/3] Copying UI/dist and Pi server files to $TARGET..."
ssh -o ConnectTimeout=8 "$TARGET" "mkdir -p /tmp/veil-deploy/server /tmp/veil-deploy/dist /tmp/veil-deploy/systemd"
rsync -az --delete "$ROOT/UI/dist/" "$TARGET:/tmp/veil-deploy/dist/"
scp -q "$ROOT/Robot/RaspberryPi/"{code.py,protocol.py,hardware.py,health.py,install-pi-server.sh} "$TARGET:/tmp/veil-deploy/server/"
scp -q "$ROOT/Robot/RaspberryPi/systemd/"* "$TARGET:/tmp/veil-deploy/systemd/"

echo "[3/3] Installing on Pi and restarting cn360-pi..."
ssh -t "$TARGET" "(python3 -c 'import gpiozero, lgpio' || sudo apt-get install -y --no-install-recommends python3-gpiozero python3-lgpio) && \
  sudo install -m 644 /tmp/veil-deploy/server/{code.py,protocol.py,hardware.py,health.py} /opt/cn360/server/ && \
  sudo rm -rf /opt/cn360/dist && sudo cp -r /tmp/veil-deploy/dist /opt/cn360/dist && \
  sudo install -m 644 /tmp/veil-deploy/systemd/cn360-pi.service /etc/systemd/system/ && \
  sudo systemctl daemon-reload && sudo systemctl restart cn360-pi && \
  rm -rf /tmp/veil-deploy && \
  sudo systemctl --no-pager --lines=5 status cn360-pi"

echo "Done! On PICO 4 open: https://${TARGET#*@}:8443"
