#!/usr/bin/env bash
# Installs the VEIL RoverC bridge on a Raspberry Pi (or any Debian/Ubuntu host).
#
#   cd UI && npm ci && npm run build
#   cd ..
#   sudo Robot/RaspberryPi/install-roverc-bridge.sh
#
# The Pi serves the built UI and /ws, and listens for the M5StickC on TCP 8766.
# Re-running upgrades the static build and bridge code; it keeps /etc/veil-bridge/bridge.env.
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "run with sudo"; exit 1; }
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"

node_bin="$(command -v node || true)"
if [[ -z "$node_bin" ]]; then
  echo "node not found. Install Node.js 18+ first, for example:"
  echo "  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -"
  echo "  sudo apt-get install -y nodejs"
  exit 1
fi
node_major="$("$node_bin" -p 'process.versions.node.split(".")[0]')"
if [[ "$node_major" -lt 18 ]]; then
  echo "node $("$node_bin" -v) is too old; the bridge needs Node.js 18+."
  exit 1
fi

if [[ ! -f "$root/UI/dist/index.html" ]]; then
  echo "UI/dist is missing. Build it first:"
  echo "  cd \"$root/UI\" && npm ci && npm run build"
  exit 1
fi
if [[ ! -d "$root/UI/node_modules/ws" ]]; then
  echo "UI/node_modules/ws is missing. Run: cd \"$root/UI\" && npm ci"
  exit 1
fi

echo "→ service user veil-bridge"
id veil-bridge >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin veil-bridge

echo "→ code in /opt/veil-bridge"
install -d -m 755 /opt/veil-bridge /opt/veil-bridge/tools /opt/veil-bridge/node_modules
rm -rf /opt/veil-bridge/dist /opt/veil-bridge/node_modules/ws
install -d -m 755 /opt/veil-bridge/dist
cp -a "$root/UI/dist/." /opt/veil-bridge/dist/
install -m 644 "$root/UI/tools/veil-bridge.mjs" /opt/veil-bridge/tools/veil-bridge.mjs
cp -a "$root/UI/node_modules/ws" /opt/veil-bridge/node_modules/ws
install -m 644 "$here/README.md" /opt/veil-bridge/README.md
install -m 644 "$root/Robot/ESP32/README.md" /opt/veil-bridge/ROVERC.md
chown -R root:root /opt/veil-bridge

echo "→ configuration /etc/veil-bridge/bridge.env"
install -d -m 750 -o root -g veil-bridge /etc/veil-bridge
if [[ ! -f /etc/veil-bridge/bridge.env ]]; then
  install -m 640 -o root -g veil-bridge "$here/roverc-bridge.env.example" /etc/veil-bridge/bridge.env
  echo "   created from the example — set both tokens before starting"
fi
chown root:veil-bridge /etc/veil-bridge/bridge.env
chmod 640 /etc/veil-bridge/bridge.env

echo "→ systemd unit"
install -m 644 "$here/systemd/veil-roverc-bridge.service" /etc/systemd/system/veil-roverc-bridge.service
systemctl daemon-reload
systemctl enable veil-roverc-bridge.service

if grep -q '^VEIL_BRIDGE_TOKEN=$' /etc/veil-bridge/bridge.env; then
  echo "! VEIL_BRIDGE_TOKEN is empty — edit /etc/veil-bridge/bridge.env, then:"
  echo "  sudo systemctl restart veil-roverc-bridge"
else
  systemctl restart veil-roverc-bridge.service
  sleep 1
  systemctl --no-pager --lines=8 status veil-roverc-bridge.service || true
  echo "✓ bridge: http://$(hostname -I | awk '{print $1}'):8765/  (sign in with VEIL_BRIDGE_TOKEN)"
  echo "  rover: tcp://0.0.0.0:8766  (set BRIDGE_HOST to this Pi's IP in Robot/ESP32/config.py)"
fi
