#!/usr/bin/env bash
# Install the CN360 Pi server + MediaMTX camera stream as systemd services.
#
#   sudo Robot/RaspberryPi/install-pi-server.sh [--plug-and-play] [path/to/UI/dist]
#
# The UI is built elsewhere (npm run build in UI/) and copied here; the Pi needs no Node.
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run with sudo"; exit 1; }

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
plug_and_play=0
if [[ "${1:-}" == "--plug-and-play" ]]; then
  plug_and_play=1
  shift
fi
dist="${1:-$root/UI/dist}"
if [[ "$plug_and_play" == 1 ]]; then
  command -v nmcli >/dev/null || { echo "Plug and Play requires Raspberry Pi OS with NetworkManager"; exit 1; }
  if systemctl is-active --quiet veil-serial-link.service || systemctl is-enabled --quiet veil-serial-link.service; then
    echo "The ASCII serial adapter already owns USB. Disable veil-serial-link.service before migrating to RoverC USB JSON."
    exit 1
  fi
fi
MTX_VERSION=v1.21.3
MTX_TAR="mediamtx_${MTX_VERSION}_linux_arm64.tar.gz"

[ -f "$dist/index.html" ] || { echo "no UI build at $dist (run npm run build in UI/ and copy dist/)"; exit 1; }

packages=(python3-aiohttp python3-smbus2 python3-serial python3-gpiozero python3-lgpio openssl curl)
if [[ "$plug_and_play" == 1 ]]; then
  packages+=(avahi-daemon)
fi
apt-get install -y --no-install-recommends "${packages[@]}"

id cn360 >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin cn360
install -d /opt/cn360/server /opt/cn360/mediamtx /etc/cn360

# MediaMTX (checksum-verified)
if [ "$(/opt/cn360/mediamtx/mediamtx --version 2>/dev/null || true)" != "$MTX_VERSION" ]; then
  tmp="$(mktemp -d)"
  base="https://github.com/bluenviron/mediamtx/releases/download/$MTX_VERSION"
  curl -fsSL -o "$tmp/$MTX_TAR" "$base/$MTX_TAR"
  curl -fsSL -o "$tmp/checksums.sha256" "$base/checksums.sha256"
  (cd "$tmp" && grep -E "[ *]$MTX_TAR\$" checksums.sha256 | sha256sum -c -)
  tar -xzf "$tmp/$MTX_TAR" -C /opt/cn360/mediamtx mediamtx
  rm -rf "$tmp"
fi
install -m 644 "$here/mediamtx.yml" /etc/cn360/mediamtx.yml

# Server + UI
install -m 644 "$here/code.py" "$here/protocol.py" "$here/hardware.py" "$here/health.py" /opt/cn360/server/
rm -rf /opt/cn360/dist && cp -r "$dist" /opt/cn360/dist

if [[ "$plug_and_play" == 1 ]]; then
  # Stage the Wi-Fi profile for auto-connect without changing the active SSH network.
  profile=veil-robot
  if ! nmcli connection show "$profile" >/dev/null 2>&1; then
    nmcli connection add type wifi ifname '*' con-name "$profile" ssid veil \
      wifi-sec.key-mgmt wpa-psk wifi-sec.psk veil1234 \
      connection.autoconnect yes connection.autoconnect-priority 50
  fi
  hostnamectl set-hostname veil
  systemctl enable avahi-daemon.service
  systemctl restart avahi-daemon.service
  install -d /etc/systemd/system/cn360-pi.service.d
  install -m 644 "$here/systemd/cn360-plug-and-play.conf" \
    /etc/systemd/system/cn360-pi.service.d/plug-and-play.conf
fi

# Self-signed certificate for HTTPS (PICO needs HTTPS for WebXR). Never commit it.
if [ ! -f /etc/cn360/cert.pem ]; then
  host="$(hostname)"
  openssl req -x509 -newkey rsa:2048 -nodes -days 825 -subj "/CN=$host.local" \
    -addext "subjectAltName=DNS:$host.local,DNS:$host,IP:192.168.4.1" \
    -keyout /etc/cn360/key.pem -out /etc/cn360/cert.pem 2>/dev/null
  chmod 600 /etc/cn360/key.pem
fi

sync  # a Pi that browns out right after install otherwise leaves 0-byte files on the SD card
install -m 644 "$here/systemd/cn360-mediamtx.service" "$here/systemd/cn360-pi.service" /etc/systemd/system/
systemctl daemon-reload
systemctl enable cn360-mediamtx.service cn360-pi.service
systemctl restart cn360-mediamtx.service cn360-pi.service
sleep 2
systemctl --no-pager --lines=6 status cn360-mediamtx.service cn360-pi.service || true
echo
echo "UI: http://$(hostname).local:8080   https://$(hostname).local:8443"
if [[ "$plug_and_play" == 1 ]]; then
  echo "Plug the RoverC into USB. At next boot the Pi will join Wi-Fi veil when available."
fi
