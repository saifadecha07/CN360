# Raspberry Pi

## Plug and Play (first install)

This path uses a Raspberry Pi running 64-bit Raspberry Pi OS with NetworkManager,
a compatible Pi camera, and a RoverC/M5StickC already flashed with the
[USB JSON firmware](../ESP32/roverc_usb/README.md). Use a USB data cable from the
Pi to the M5StickC and keep the wheels clear for the first drive check.

Build the UI, copy the repository and built `UI/dist` to the Pi, then run:

```bash
sudo Robot/RaspberryPi/install-pi-server.sh --plug-and-play
```

The installer registers the Pi as `veil.local`, sets up Wi-Fi auto-connect to
`veil` / `veil1234` for the next boot, and enables the Pi server and MediaMTX.
The server auto-detects a single compatible USB RoverC. If there are several
matching serial devices, set `CN360_USB_PORT` to the intended stable
`/dev/serial/by-id/…` path in a systemd override. The older
`veil-serial-link.service` must be disabled before this installation because
it also opens the USB port and uses a different wire protocol.

At each use, turn on the robot and open [VEIL](https://veil-rho-six.vercel.app)
on a device connected to `veil`. Use current Chrome and allow local network access
when it asks. Use `http://veil.local:8080` when Wi-Fi has no internet.
The Pi will report the RoverC ready after a USB handshake. Unplugging USB
invalidates the current drive session. After reconnecting, press a drive
control again to move. Keep this profile on a dedicated robot LAN.


The Pi is the robot's controller and web host:

```text
browser (LAN / Vercel / PICO)
   │  HTTPS + /ws                (Cloudflare Tunnel or LAN)
   ▼
Pi: Node bridge ── 127.0.0.1:8766 ── serial_link.py ── USB ── M5StickC + RoverC
   │
   └─ camera publisher ── RTSPS ──▶ MediaMTX VPS ── WebRTC ──▶ browser
```

| Path | What |
|---|---|
| `code.py` | Python robot server (aiohttp): serves `UI/dist`, `/ws` (Protocol v1), proxies `/cam/whep` to MediaMTX, 50 Hz drive loop + 300 ms failsafe. See [CN360 Pi server](#cn360-pi-server-camera--control). |
| `protocol.py` | Parse / clamp / seq gate / mecanum mix, no I/O (tests: `TestTools/test_protocol.py`) |
| `hardware.py` | Pan/tilt servos (hardware PWM), ACT LED, RoverC I2C — each reports whether it is present |
| `health.py` | `GET /health`: under-voltage, temperature, camera server, damaged UI files. See `_docs/fault-handling.md` |
| `mediamtx.yml` | Pi camera → H.264 → WHEP on `127.0.0.1:8889`, media over UDP 8189 |
| `install-pi-server.sh` | Installs MediaMTX + `code.py` + built UI as `cn360-mediamtx` / `cn360-pi` services |
| `install-roverc-bridge.sh` | Installs the Node bridge + built UI as the `veil-roverc-bridge` systemd service |
| `roverc-bridge.env.example` | Tokens and ports → `/etc/veil-bridge/bridge.env` |
| `systemd/veil-roverc-bridge.service` | Unit: starts at boot, unprivileged user, hardening |
| `serial_link.py` | USB serial ⇄ TCP adapter for the M5StickC (same Protocol v1 lines) |
| `install-serial-link.sh` | Installs the adapter as the `veil-serial-link` systemd service |
| `serial-link.env.example` | Serial device and loopback bridge address → `/etc/veil-serial-link/link.env` |
| `systemd/veil-serial-link.service` | Unit: starts at boot, `dialout` access, hardening |
| `cloudflared/config.yml.example` | Optional public HTTPS hostname for the Pi (WebXR) |
| `video_publisher/` | Camera → H.264 → MediaMTX publisher with automatic recovery (below) |
| `install-publisher.sh` | Installs the publisher as the `veil-publisher` systemd service |
| `publisher.env.example` | Every camera setting, with defaults → `/etc/veil-publisher/publisher.env` |
| `systemd/veil-publisher.service` | Unit: starts at boot, watchdog, unprivileged user, hardening |
| `tests/` | `python3 -m unittest discover -s tests` (standard library only) |

## CN360 Pi server (camera + control)

One origin on the Pi serves the UI, `/ws` and the camera. The browser needs nothing else.

```text
browser ──http :8080 / https :8443──▶ code.py ── /            UI/dist
                                         ├──── /ws          Protocol v1 → servos, ACT LED, RoverC (I2C)
                                         └──── /cam/whep ──▶ MediaMTX 127.0.0.1:8889 ◀── Pi camera
browser ◀──────────── WebRTC media, UDP 8189 ──────────────────────┘
```

Install (the Pi needs no Node; build the UI on a laptop and copy `UI/dist` over):

```bash
# laptop
cd UI && npm run build && cd ..
# copy Robot/RaspberryPi/ and UI/dist to the Pi, then on the Pi:
sudo Robot/RaspberryPi/install-pi-server.sh path/to/UI/dist
journalctl -u cn360-pi -u cn360-mediamtx -f
```

Open `http://<pi>:8080` (desktop) or `https://<pi>:8443` (PICO / WebXR; accept the self-signed
certificate once).

What each command does today:

| Command | Hardware | Status |
|---|---|---|
| `HEAD` | Pan/tilt SG90 on GPIO12/13 (hardware PWM, limits from `pantilt/control.py`) | works; PWM is cut after 1.5 s still |
| `LIGHT` | On-board ACT LED (on/off only) | works |
| `DRIVE` | RoverC over I2C `0x38` | needs `/dev/i2c-1` (enable I2C) and the RoverC wired; wheel order still unmeasured (H-1) |
| `STATUS` battery | ADS1115 | not fitted: always `0.00 V` (means "not measured") |

`HELLO` says `hardware` unless `--mock` is given. `speed_mode` uses the proposal from
`_docs/system-design.md` §9 (1 = 50 %, 2 = 100 %) until the team decides.

Only one process can own the camera: stop `cn360-mediamtx` before running `rpicam-*` or `pantilt/`.

## RoverC bridge on the Pi

The Pi serves the UI and `/ws`, and makes the M5StickC look like a rover on
`127.0.0.1:8766`. The current setup uses **USB**: the M5StickC is plugged into
the Pi, and `serial_link.py` forwards Protocol v1 lines both ways.

```bash
# on the Pi, from the repo root
cd UI
npm ci
npm run build
cd ..

# 1. bridge + UI service
sudo Robot/RaspberryPi/install-roverc-bridge.sh
sudoedit /etc/veil-bridge/bridge.env    # set both tokens
sudo systemctl restart veil-roverc-bridge

# 2. USB serial adapter
sudo Robot/RaspberryPi/install-serial-link.sh
sudoedit /etc/veil-serial-link/link.env # SERIAL_PORT (see below)
sudo systemctl restart veil-serial-link

journalctl -u veil-roverc-bridge -u veil-serial-link -f
```

Find the M5StickC serial device:

```bash
ls /dev/ttyACM* /dev/ttyUSB* 2>/dev/null
# or: dmesg | grep -E 'tty(ACM|USB)' | tail
```

- M5StickC Plus with CH9102 → usually `/dev/ttyUSB0`
- M5StickC Plus2 / ESP32-S3 USB → usually `/dev/ttyACM0`

Generate the tokens with `openssl rand -hex 32`:

| Token | Used by |
|---|---|
| `VEIL_BRIDGE_TOKEN` | browser sign-in at `http://<pi-ip>:8765/` |
| `VEIL_ROVER_TOKEN` | must equal `ROVER_TOKEN` in `Robot/ESP32/config.py` |

In the firmware config set:

```python
LINK_MODE = "usb"
ROVER_TOKEN = "<same as VEIL_ROVER_TOKEN>"
```

The bridge env defaults `ROVER_HOST=127.0.0.1`, so only the local adapter can
connect; 8766 is not exposed on the LAN. The test bench is
`http://<pi-ip>:8765/#/test`; enter the bridge token once and the HttpOnly cookie
lasts 12 hours.

### Wi-Fi instead of USB (optional)

If the M5StickC is not tethered:

```python
LINK_MODE = "wifi"
BRIDGE_HOST = "<pi-ip>"
BRIDGE_PORT = 8766
ROVER_TOKEN = "<same token>"
```

and set `ROVER_HOST=0.0.0.0` in `/etc/veil-bridge/bridge.env` so the rover can
dial the Pi. The rest of the stack is unchanged.

### Public HTTPS (needed for PICO WebXR)

Use a Cloudflare Tunnel on the Pi; no router port-forwarding and no public TCP
8766. The tunnel forwards `https://rover.example.com` to `127.0.0.1:8765`.

```bash
cloudflared tunnel login
cloudflared tunnel create veil-rover
cloudflared tunnel route dns veil-rover rover.example.com
sudo mkdir -p /etc/cloudflared
sudo cp ~/.cloudflared/<TUNNEL-ID>.json /etc/cloudflared/
sudo cp Robot/RaspberryPi/cloudflared/config.yml.example /etc/cloudflared/config.yml
sudoedit /etc/cloudflared/config.yml    # tunnel id + hostname
sudo cloudflared service install
```

Open `https://rover.example.com/`, sign in, then `#/test` (or `#/immersive?mode=live`
for VR). For a domainless test, `cloudflared tunnel --url http://127.0.0.1:8765`
prints a temporary `trycloudflare.com` URL — same WebXR/HTTPS behaviour, new URL
each run.

To use the **Vercel UI** instead of the Pi-served UI, allow its origin on the Pi
and open it with the bridge host and token:

```bash
# /etc/veil-bridge/bridge.env
VEIL_BRIDGE_ALLOW_ORIGIN=https://veil-rho-six.vercel.app
```

```
https://veil-rho-six.vercel.app/?robot=rover.example.com&token=<VEIL_BRIDGE_TOKEN>#/test
```

The token is read once, removed from the address bar, and kept in `sessionStorage`
for reloads. The Vercel origin is needed because the browser opens a cross-origin
WebSocket; the Pi-served UI is same-origin and needs no extra setting.

### Honest limits of the control link

- Browser → Pi is HTTPS/WSS through the tunnel. Pi → RoverC is a USB serial link
  on the same machine, authenticated with `VEIL_ROVER_TOKEN`; there is no network
  port to expose.
- The bridge allows one operator and one rover. A missing or unauthenticated
  rover is not shown as a fake connection.
- The Pi bridge serves the UI and control only. Camera video still goes through
  the MediaMTX publisher below; without it the live screen shows NO SIGNAL while
  the test bench still drives.
- Video on the Pi-served UI is not wired to the remote MediaMTX source; use the
  Vercel UI (above) when you need the camera, or `#/test` for driving only.
- USB serial is shared with the MicroPython console. The adapter sets the port to
  raw mode; keep `DEBUG = False` in the firmware so log lines do not interleave
  with protocol frames. If the board resets when the port opens, the adapter
  reconnects automatically.

## Video publisher

```bash
sudo ./install-publisher.sh                     # packages, user, code, env file, service
sudoedit /etc/veil-publisher/publisher.env      # server, device id/key, camera, resolution
sudo systemctl restart veil-publisher
journalctl -u veil-publisher -f
```

**What it does:**
1. Detects the camera: CSI via Picamera2 first, then USB via OpenCV. `CAMERA_TYPE` forces one, and `test` generates frames with no camera.
2. Encodes H.264 with the cheapest working option on *this* Pi:
   - the VideoCore hardware encoder on a Pi Zero 2 to Pi 4;
   - `h264_v4l2m2m` when it actually works;
   - otherwise libx264 (Pi 5 has no H.264 encoder).
   The output is baseline profile with no B-frames, so every browser can decode it.
3. Publishes over RTSPS to MediaMTX with a short-lived token from VEIL (`STREAM_TOKEN_URL`).
4. Recovers on its own:
   - **Exponential backoff:** 1 s → `RECONNECT_MAX_DELAY`, ±20 % jitter, reset after 30 s of stable streaming.
   - **Stall detection:** distinguishes "camera stalled" from "network or server stalled".
   - **Token caching:** reuses the token across reconnects.
   - **Clean shutdown:** on SIGTERM it closes ffmpeg and releases the camera.
5. Logs every camera, connection, publishing and recovery event to the journal, with credentials redacted.

`python3 -m video_publisher --probe` (from `/opt/veil-publisher`) prints the cameras, encoders and ffmpeg capabilities this Pi really has. `--check-config` validates the env file.

To stream only on the robot's own Wi-Fi with a local MediaMTX, set `STREAM_SERVER_URL=rtsp://127.0.0.1:8554` and leave `STREAM_TOKEN_URL` empty.

See [_docs/streaming/](../../_docs/streaming/README.md) for the architecture, deployment, security and troubleshooting.
