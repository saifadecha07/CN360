# Raspberry Pi setup

Use 64-bit Raspberry Pi OS on a Raspberry Pi 4, a compatible CSI camera on a
pan/tilt servo head (pan GPIO 12, tilt GPIO 13, ±80° each), and
an M5StickC + RoverC flashed with the [USB firmware](../ESP32/roverc_usb/README.md).
Connect the Pi and controller device to the same trusted Wi-Fi. The Pi does
not need Node.js.

## Install

1. Set up Wi-Fi and SSH in Raspberry Pi OS. Flash the RoverC and attach it to
   the Pi with a USB data cable. Keep the wheels clear for the first test.
2. On a development computer, build the UI from the repository root.

   ```bash
   npm --prefix UI ci
   npm --prefix UI run build
   ```

3. Copy `Robot/RaspberryPi/` and `UI/dist/` to the Pi. Run the installer from
   the copied repository root.

   ```bash
   sudo bash Robot/RaspberryPi/install-pi-server.sh --plug-and-play UI/dist
   ```

   The flag sets the hostname to `veil` and enables mDNS for `veil.local`.
   Wi-Fi provisioning uses the profile you configured in Raspberry Pi OS.
   If its SSID is different from `veil`, set `CN360_WIFI_SSID` in
   `/etc/cn360/server.env` so the optional status LEDs use the correct network.
   To keep the current hostname, omit `--plug-and-play` and use the Pi's own
   hostname or IP to reach it.

4. On desktop, open `http://<pi-ip>:8080/` for LAN testing. For PICO 4 or
   encrypted access, open `https://<pi-hostname>:8443/` using a matching
   certificate that the client trusts.

The installer enables `cn360-pi` and `cn360-mediamtx`. The Pi serves the UI
and signalling on one origin. WebRTC media reaches the browser on UDP 8189.

## Certificates and browser launchers

The installer creates a local certificate if neither certificate nor key
exists. You can provide a trusted certificate chain at `/etc/cn360/cert.pem`
and its key at `/etc/cn360/key.pem`, then restart `cn360-pi`. Keep the key
readable only by root. A public certificate for a hostname you control can
be issued using DNS validation without exposing Pi ports to the Internet.
Ensure that hostname resolves to the Pi's LAN address and renew the certificate
before expiry.

The Pi-hosted UI is the default. For an optional Vercel launcher, set the build
variable `VITE_VEIL_PI_HOST` to the hostname on the Pi certificate. The launcher
uses port 8443, checks `/health`, and opens the UI on the Pi. If browser local
network permissions block the check, the launcher also offers a direct link.

### Internet fallback for mobile hotspots

The launcher can open the Pi UI through an authenticated Cloudflare Tunnel when
the local health check fails or times out. Both devices need internet access
for this route. The Pi still joins the hotspot using its Raspberry Pi OS
Wi-Fi profile. The tunneled and direct UI use the same Pi service, operator
slot, and drive failsafe. The launcher chooses the route before opening the
room. To change routes after a connection drops, return to the Vercel launcher
and connect again.

1. Create a Cloudflare Access self-hosted application for the entire relay
   hostname, such as `rover.example.com`. Allow only your operators. Create
   a locally managed named Cloudflare Tunnel on the Pi and route that hostname
   to it. Use [cn360.yml.example](cloudflared/cn360.yml.example) as the tunnel
   configuration. Fill in the tunnel ID, credentials path, hostname, Access
   team name, and Access application audience. Set `originServerName` and
   `caPool` to match the Pi's HTTPS certificate. Keep Access validation
   enabled on the entire hostname, including `/ws` and `/cam/`. Do not forward
   ports 8080 or 8443 from the internet to the Pi.
2. Install and start `cloudflared` as a service on the Pi. Before enabling the
   fallback, open the relay URL in a private browser window and verify that
   the UI and WebSocket require Access. Sign in as an allowed operator and
   confirm that the room opens. The initial sign-in happens on the relay
   hostname and later visits use the existing Access session.
3. For camera video when peers cannot reach each other, configure TURN under
   `webrtcICEServers2` in the Pi's `/etc/cn360/mediamtx.yml`. Use the coturn
   deployment in [deployment](../../deployment/README.md) or another
   reachable TURN service. For the project's coturn shared-secret setup use
   an entry like the one below, with the real secret stored only on the Pi
   and TURN server. Restart `cn360-mediamtx` after updating the configuration.
4. Set `VITE_VEIL_RELAY_URL=https://rover.example.com/` in Vercel and redeploy.
   Test the same Connect button first on a network that can reach the Pi
   locally, then with local access blocked. Keep the robot stationary while
   verifying that the room and camera open and that the connection drops
   cleanly when the hotspot disconnects.

```yaml
webrtcICEServers2:
  - url: turn:media.example.com:3478?transport=udp
    username: AUTH_SECRET
    password: REPLACE_WITH_TURN_SHARED_SECRET
    clientOnly: false
  - url: turn:media.example.com:3478?transport=tcp
    username: AUTH_SECRET
    password: REPLACE_WITH_TURN_SHARED_SECRET
    clientOnly: false
```

## Check a running Pi

```bash
curl -fsS http://127.0.0.1:8080/health
journalctl -u cn360-pi -u cn360-mediamtx -n 80
```

- **Wheels unavailable** — verify the USB data cable and RoverC firmware.
  If several USB serial devices match, set `CN360_USB_PORT` to the correct
  `/dev/serial/by-id/…` device in a systemd override. The default service
  uses USB. The optional direct I²C setup uses `CN360_ROVER_LINK=i2c`.
- **Connected but no video** — check MediaMTX and CSI detection, and verify
  that the client can reach the Pi on UDP 8189.
- **Busy** — close the previous operator tab before opening another.

The `deploy-to-pi.sh` helper updates an already installed Pi. Pass its SSH
destination, for example `bash Robot/RaspberryPi/deploy-to-pi.sh user@veil.local`.
The update restarts the control service.

## Development tests

```bash
python3 -m unittest discover -s TestTools
python3 -m unittest discover -s Robot/RaspberryPi/tests
```

See [wiring](../../_docs/pi-pinout.md), the [command protocol](../../_docs/protocol.md),
and [fault handling](../../_docs/fault-handling.md).

## Optional integrations

The repository also contains a separate Node bridge and serial adapter for
the [older MicroPython firmware](../ESP32/README.md), plus an
[optional camera publisher and relay](../../deployment/README.md). The
USB JSON installation above uses the aiohttp server directly. Stop the
serial adapter before handing its USB port to `cn360-pi`.
