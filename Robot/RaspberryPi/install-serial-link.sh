#!/usr/bin/env bash
# Installs the USB serial link between the M5StickC and the RoverC bridge.
# Run install-roverc-bridge.sh first (it creates /opt/veil-bridge and the bridge service).
#
#   sudo Robot/RaspberryPi/install-serial-link.sh
#   sudoedit /etc/veil-serial-link/link.env    # set SERIAL_PORT
#   sudo systemctl restart veil-serial-link
set -euo pipefail
[[ $EUID -eq 0 ]] || { echo "run with sudo"; exit 1; }
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"

[[ -d /opt/veil-bridge ]] || {
  echo "install the bridge first: sudo Robot/RaspberryPi/install-roverc-bridge.sh"
  exit 1
}

echo "→ packages"
apt-get update
apt-get install -y --no-install-recommends python3-serial

echo "→ service user veil-serial (group dialout)"
id veil-serial >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin veil-serial
usermod -aG dialout veil-serial

echo "→ adapter in /opt/veil-bridge/tools"
install -d -m 755 /opt/veil-bridge/tools
install -m 644 "$here/serial_link.py" /opt/veil-bridge/tools/serial_link.py

echo "→ configuration /etc/veil-serial-link/link.env"
install -d -m 750 -o root -g veil-serial /etc/veil-serial-link
if [[ ! -f /etc/veil-serial-link/link.env ]]; then
  install -m 640 -o root -g veil-serial "$here/serial-link.env.example" /etc/veil-serial-link/link.env
  echo "   created from the example — set SERIAL_PORT before starting"
fi
chown root:veil-serial /etc/veil-serial-link/link.env
chmod 640 /etc/veil-serial-link/link.env

echo "→ systemd unit"
install -m 644 "$here/systemd/veil-serial-link.service" /etc/systemd/system/veil-serial-link.service
systemctl daemon-reload
systemctl enable veil-serial-link.service

port="$(grep -E '^SERIAL_PORT=' /etc/veil-serial-link/link.env | cut -d= -f2 || true)"
if [[ -n "$port" && ! -e "$port" ]]; then
  echo "! $port does not exist yet. Available ports:"
  ls /dev/ttyACM* /dev/ttyUSB* 2>/dev/null || echo "  (none — check the USB cable and dmesg)"
  echo "  edit /etc/veil-serial-link/link.env, then: sudo systemctl restart veil-serial-link"
else
  systemctl restart veil-serial-link.service
  sleep 1
  systemctl --no-pager --lines=8 status veil-serial-link.service || true
  echo "✓ serial link: $port ⇄ tcp 127.0.0.1:8766"
fi
