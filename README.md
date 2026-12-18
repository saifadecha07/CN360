# CN360 · VEIL

VEIL is a browser control room for the CN360 telepresence rover. Open it on a
desktop browser or step inside it with a PICO 4 headset over WebXR. You can sit
in a cockpit and drive, or *become* the robot so that its camera head follows
your own head.

A Raspberry Pi 4 serves the UI. It sends wheel commands over USB to an M5StickC
Plus mounted on a RoverC mecanum base, moves a pan/tilt camera head with
hardware PWM, and streams the CSI camera to the browser over WebRTC.

## Experimental demonstration

- [CN360 final project demo videos (Google Drive folder)](https://drive.google.com/drive/folders/1Q8eso9zV9hPg-_0Hou_hrENVEh66cVs9)
- [Demo screen recording · 2026-12-08](https://drive.google.com/file/d/1qNze3LSKbdhPmMUElOs9LtL82mgrNlEy/view)
- [Inside VR view Google Drive](https://drive.google.com/file/d/152ehASs4hrufefeKyvVkVomdfznlZn5r/view?usp=sharing)
- [Outside VR view Google Drive](https://drive.google.com/file/d/1-xmq5l68ICTYAPD-uXBnDJUxWU-BITTg/view?usp=drive_link)

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Try it without a robot](#try-it-without-a-robot)
- [Hardware](#hardware)
- [Build the real robot](#build-the-real-robot)
- [Using VEIL](#using-veil)
- [Command protocol](#command-protocol)
- [Configuration](#configuration)
- [Optional integrations](#optional-integrations)
- [Testing](#testing)
- [Troubleshooting](#troubleshooting)
- [Safety and security](#safety-and-security)
- [Repository layout](#repository-layout)
- [Contributing](#contributing)
- [License](#license)

## Features

- **Two modes.** In **DRIVE** you sit in a cockpit and drive the rover. In
  **VEIL** you see through the robot's eyes and its head follows your head.
- **Desktop and VR from one codebase.** Vite, TypeScript, Three.js and WebXR,
  with keyboard and mouse on desktop and controllers on PICO 4.
- **Low-latency video.** The Pi camera goes through MediaMTX and is played over
  WebRTC (WHEP) on the same origin as the UI.
- **Safety first.** Only one operator at a time, a 300 ms drive watchdog on the
  Pi, a separate watchdog in the RoverC firmware, a dead-man grip in VR, and an
  emergency stop that is always available.
- **Honest UI.** Every video source is labelled `SIMULATED`, `PRERECORDED`,
  `LIVE` or `NO SIGNAL`. The UI never invents sensor data the robot does not
  report.
- **Plug and play.** One installer script sets up the Pi as `veil.local` with
  systemd services, TLS and optional connection status LEDs.
- **Develop without hardware.** A mock robot speaks the same protocol, so the
  whole UI and its tests run on a laptop.

## How it works

```text
Browser (desktop or PICO 4)
   │
   ├── HTTPS  /            UI built from UI/ and served by the Pi
   ├── WSS    /ws          text commands  ─► Pi (aiohttp, Robot/RaspberryPi/code.py)
   │                                          ├─ USB JSON ─► M5StickC + RoverC wheels
   │                                          ├─ PWM GPIO12/13 ─► pan/tilt servos
   │                                          └─ ACT LED light
   ├── HTTPS  /health      hardware and operator status
   └── WebRTC /cam/whep    CSI camera ─► MediaMTX, media over UDP 8189
```

The Pi runs two systemd services: `cn360-pi` (UI, WebSocket, health) and
`cn360-mediamtx` (camera). The browser and the Pi share one origin, so no
separate web server is needed. The Pi does not need Node.js.

## Try it without a robot

You need [Node.js 24](https://nodejs.org/). From the repository root:

```bash
npm --prefix UI ci
npm --prefix UI run mock   # terminal 1: simulated robot on ws://localhost:8765/ws
npm --prefix UI run dev    # terminal 2: UI on http://localhost:5173
```

Open <http://localhost:5173>. The Vite dev server proxies `/ws`, `/health` and
`/cam` to the mock. The mock announces itself as `mock`, so the UI labels it
**Simulated**. It supports discovery, driving, the head and the light, and it
enforces the same one-operator and watchdog rules. It does not simulate video.

To develop against a real Pi instead of the mock, set the Pi's address before
you start Vite:

```bash
VEIL_ROBOT_HOST=veil.local:8080 npm --prefix UI run dev
# Pi over HTTPS:
VEIL_ROBOT_HOST=veil.local:8443 VEIL_ROBOT_SECURE=1 npm --prefix UI run dev
```

WebXR on PICO 4 requires HTTPS. `npm --prefix UI run dev:https` serves Vite
over HTTPS with a self-signed certificate in `UI/.certs/key.pem` and
`UI/.certs/cert.pem`. Create these yourself; they are not committed.

## Hardware

| Part | Notes |
| --- | --- |
| Raspberry Pi 4 | 64-bit Raspberry Pi OS, with a reliable power supply |
| CSI camera | Any camera that the Pi's camera stack detects |
| Two hobby servos (SG90 class) | Pan/tilt head for the camera, 5 V supply with a common ground |
| M5StickC Plus + RoverC | Mecanum base, flashed with the [USB firmware](Robot/ESP32/roverc_usb/README.md) |
| USB data cable | From the Pi to the M5StickC (a charge-only cable will not work) |
| 3 LEDs + resistors (optional) | Connection status: red, yellow, green |

Wiring (BCM numbering):

| Device | Raspberry Pi connection |
| --- | --- |
| Camera | CSI connector |
| M5StickC + RoverC | USB |
| Pan servo signal | GPIO 12, physical pin 32 (PWM0) |
| Tilt servo signal | GPIO 13, physical pin 33 (PWM1) |
| Green status LED (optional) | GPIO 17, physical pin 11 |
| Yellow status LED (optional) | GPIO 27, physical pin 13 |
| Red status LED (optional) | GPIO 22, physical pin 15 |

Hardware PWM needs this line in `/boot/firmware/config.txt`:

```ini
dtoverlay=pwm-2chan,pin=12,func=4,pin2=13,func2=4
```

Both servos move within ±80°. Check the mechanical clearance before the first
full sweep. The status LEDs mean: red, the Pi is not on the configured Wi-Fi;
yellow, it is on the network and waiting for an operator; green, an operator
is connected. See the [wiring guide](_docs/pi-pinout.md) and
[hardware notes](_docs/hardware.md).

## Build the real robot

### 1. Flash the RoverC firmware

Install `arduino-cli` with the ESP32 core 3.3.12 and the M5Unified,
ArduinoJson 7 and WebSockets libraries. Then:

```bash
cp Robot/ESP32/roverc_usb/config.example.h Robot/ESP32/roverc_usb/config.h
arduino-cli compile --fqbn esp32:esp32:m5stack_stickc_plus Robot/ESP32/roverc_usb
arduino-cli upload  --fqbn esp32:esp32:m5stack_stickc_plus -p <serial-port> Robot/ESP32/roverc_usb
```

`config.h` holds local settings, such as Wi-Fi details, and is ignored by Git.
The firmware speaks newline-delimited JSON at 115200 baud. See the
[firmware guide](Robot/ESP32/roverc_usb/README.md).

### 2. Build the UI

On your development computer:

```bash
npm --prefix UI ci
npm --prefix UI run build    # output in UI/dist/
```

### 3. Install the Pi server

Set up Wi-Fi and SSH in Raspberry Pi OS. Copy `Robot/RaspberryPi/` and
`UI/dist/` to the Pi, keeping the same folder layout. Then run this from the
copied repository root:

```bash
sudo bash Robot/RaspberryPi/install-pi-server.sh --plug-and-play UI/dist
```

`--plug-and-play` renames the Pi to `veil` and enables mDNS, so it answers at
`veil.local`. Leave the flag out to keep the current hostname. The installer
enables the `cn360-pi` and `cn360-mediamtx` services and creates a local TLS
certificate in `/etc/cn360/` if none exists.

### 4. Connect

| Client | Address |
| --- | --- |
| Desktop on the LAN | `http://veil.local:8080/` |
| PICO 4 or any encrypted access | `https://veil.local:8443/` with a certificate the device trusts |

For a certificate the headset trusts, put a trusted chain at
`/etc/cn360/cert.pem` and its key at `/etc/cn360/key.pem`, then restart
`cn360-pi`. A certificate for a hostname you own can be issued with DNS
validation without exposing the Pi to the internet.

To update an installed Pi from your computer:

```bash
bash Robot/RaspberryPi/deploy-to-pi.sh user@veil.local
```

The [Raspberry Pi guide](Robot/RaspberryPi/README.md) has the full details.

## Using VEIL

| Mode | What it does |
| --- | --- |
| **DRIVE** | Sit in the cockpit and drive the RoverC. The robot camera is on the cockpit wall, and the right stick tilts the camera. |
| **VEIL** | Become the robot. The optics stay fixed in front of your eyes and only the camera image moves. In VR the real head follows your head: yaw → pan, pitch → tilt, both ±80°. Use **PAUSE HEAD / RESUME HEAD** to freeze or resume it. On desktop, drag to aim the head. |

Head-follow needs a visible, tracked VR session and a robot that reports a
pan/tilt head (or the mock). Tracking loss, E-STOP or link loss stops the
mapping. It resumes when tracking returns. Head motion never turns the base.
Servo angles are commanded only, because protocol v1 has no joint feedback.
See the [embodiment guide](_docs/veil-embodiment.md).

| Action | Desktop | PICO 4 |
| --- | --- | --- |
| Drive | Hold `W/A/S/D` | Hold either grip; left stick moves and slides, right stick rotates |
| Switch mode | `1` / `2` or `M` | Left `X` |
| Recenter | `R` | Right `B` |
| Toggle the Pi ACT light | `L` | Right `A` |
| Emergency stop | `Space` or `Esc` | Left `Y` |

## Command protocol

The browser sends one text command per line over `/ws` (subprotocol
`veil-v1`). Sequence numbers increase within a session.

| Message | Format | Direction |
| --- | --- | --- |
| Drive | `DRIVE,seq,linear,angular,speed_mode[,strafe]` | browser → Pi |
| Camera head | `HEAD,seq,yaw,pitch,roll` | browser → Pi |
| Light | `LIGHT,seq,level` | browser → Pi |
| Greeting | `HELLO,seq,hardware\|mock,version` | Pi → browser |
| Status | `STATUS,seq,battery_v,ack_seq` | Pi → browser, every second |

- Drive axes are in −1…+1. Gear 1 caps the wheels near 50%.
- `HEAD` drives the pan and tilt servos, clamped to ±80°. Only `DRIVE` moves
  the wheels.
- The Pi stops the wheels if no `DRIVE` arrives for 300 ms or the operator
  disconnects.
- WebSocket close codes: `1013` busy, `4001` taken over by another operator,
  `1012` RoverC availability changed.

The full contract is in [_docs/protocol.md](_docs/protocol.md). Keep the
browser, the Pi and the mock aligned with it.

## Configuration

**Pi server.** Set these in `/etc/cn360/server.env` or in a systemd override for
`cn360-pi`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `CN360_ROVER_LINK` | `usb` | `usb` for the USB JSON firmware, or `i2c` for the optional direct I²C link |
| `CN360_USB_PORT` | auto-detect | Serial device to use when several match, e.g. `/dev/serial/by-id/…` |
| `CN360_WIFI_SSID` | `veil` | Wi-Fi network checked by the status LEDs |
| `CN360_ALLOW_ORIGINS` | none | Comma-separated extra origins allowed to open `/ws` (same origin is always allowed) |

**UI build.** Set these as Vite environment variables, for example in
`UI/.env.local` or in Vercel.

| Variable | Purpose |
| --- | --- |
| `VITE_VEIL_PI_HOST` | Pi hostname used by the hosted launcher (default `veil.local`) |
| `VITE_VEIL_RELAY_URL` | Cloudflare Tunnel URL used when the Pi cannot be reached locally |
| `VITE_VEIL_ROBOTS` | Comma-separated robot origins to probe during discovery |

**Dev server.** `VEIL_ROBOT_HOST` (default `localhost:8765`) and
`VEIL_ROBOT_SECURE=1` choose where Vite proxies `/ws`, `/health` and `/cam`.

## Optional integrations

None of these are needed for the standard LAN setup.

- **Hosted launcher (Vercel).** Deploy `UI/` to Vercel and set
  `VITE_VEIL_PI_HOST`. The launcher checks `https://<host>:8443/health` and
  opens the UI on the Pi.
- **Internet fallback.** When the Pi is not reachable locally, for example on a
  mobile hotspot, the launcher can open it through a Cloudflare Tunnel protected
  by Cloudflare Access. Start from
  [cn360.yml.example](Robot/RaspberryPi/cloudflared/cn360.yml.example) and set
  `VITE_VEIL_RELAY_URL`. Never forward ports 8080 or 8443 to the internet.
- **Off-LAN camera relay.** [`deployment/`](deployment/README.md) runs MediaMTX,
  Caddy and coturn on a VPS with Docker Compose. The Pi publishes with
  [`video_publisher`](Robot/RaspberryPi/video_publisher) and viewers get
  short-lived tokens from `UI/api/stream`. See the
  [streaming docs](_docs/streaming/README.md).
- **TURN.** For video across networks, add a TURN server under
  `webrtcICEServers2` in `/etc/cn360/mediamtx.yml`.
- **Legacy MicroPython stack.** The older [MicroPython firmware](Robot/ESP32/README.md)
  with the Node bridges in `UI/tools/` and `serial_link.py` on the Pi. The USB
  JSON firmware above replaces it.
- **Pan/tilt prototype.** [`Robot/RaspberryPi/pantilt/`](Robot/RaspberryPi/pantilt/README.md)
  is the standalone servo and WebRTC prototype that the head control grew out of.

## Testing

Run the same checks as CI before opening a pull request:

```bash
npm --prefix UI ci
npm --prefix UI run build
npm --prefix UI test
python -m unittest discover -s TestTools
python -m unittest discover -s Robot/RaspberryPi/tests
python -m unittest discover -s Robot/ESP32/tests
```

Browser end-to-end tests use Playwright and axe against a loopback mock. They
never send commands to physical hardware:

```bash
cd UI
npx playwright install chromium
node tests/e2e/smoke.mjs   # screenshots go to tests/e2e/screenshots/
```

Set `CHROME_PATH` to use a Chromium you already have. Test against the mock
before driving real hardware, and keep the wheels off the floor for the first
run. `TestTools/ws_monitor.py` is a small WebSocket monitor for debugging a
running robot.

## Troubleshooting

Start with the health endpoint and the service logs on the Pi:

```bash
curl -fsS http://127.0.0.1:8080/health
journalctl -u cn360-pi -u cn360-mediamtx -n 80
```

| Symptom | What to check |
| --- | --- |
| Page loads but drive is unavailable | `hardware.drive` in `/health`, the USB data cable and the RoverC firmware. If several serial devices match, set `CN360_USB_PORT`. |
| Browser says the robot is busy | Close the other operator's tab. Only one operator can be connected. |
| No video | `camera` in `/health`, the CSI cable, the MediaMTX logs, and whether the client can reach UDP 8189. |
| PICO refuses to connect | Open the hostname on the Pi's certificate and make sure the headset trusts its issuer. |
| Pi reports undervoltage | Check the Pi and servo power. The servos pause while undervoltage is active. |
| VEIL pauses | A hidden tab or dropped socket stops output. Enter VEIL again after reconnecting. |

More in [fault handling](_docs/fault-handling.md) and the
[streaming troubleshooting guide](_docs/streaming/troubleshooting.md).

## Safety and security

- Test with the wheels clear of the floor, and keep the emergency stop within
  reach.
- Run the rover on a trusted LAN. The control endpoint allows one operator and
  has motor watchdogs, but it has **no operator authentication**. HTTPS
  identifies the Pi and encrypts the link. To control the robot beyond the LAN,
  put an access-control layer such as Cloudflare Access in front of it.
- Never commit Wi-Fi credentials, TLS keys or `.env` files. Copy the
  `*.example` files instead; the real ones are in `.gitignore`.
- Report security issues privately to the maintainers, not in a public issue.

## Repository layout

| Path | Contents |
| --- | --- |
| [`UI/`](UI/README.md) | Web app (Vite, TypeScript, Three.js, WebXR), mock robot, Vercel API and tests |
| [`Robot/RaspberryPi/`](Robot/RaspberryPi/README.md) | Pi server, hardware drivers, installer, systemd units, MediaMTX config, video publisher |
| [`Robot/ESP32/roverc_usb/`](Robot/ESP32/roverc_usb/README.md) | USB JSON firmware for the M5StickC + RoverC |
| [`Robot/ESP32/`](Robot/ESP32/README.md) | Legacy MicroPython firmware |
| [`TestTools/`](TestTools) | Protocol and health tests, WebSocket monitor |
| [`deployment/`](deployment/README.md) | Optional off-LAN media relay (MediaMTX, Caddy, coturn) |
| [`_docs/`](_docs/README.md) | Wiring, protocol, fault handling, streaming and design notes |
| [`.claude/skills/`](.claude/skills) | Project conventions for AI coding assistants |
| [`.github/workflows/`](.github/workflows/ci.yml) | CI: web build and tests, Python tests |

## Contributing

Issues and pull requests are welcome. In a bug report, include the hardware or
simulator you used, the steps to reproduce, and the expected and observed
results.

- Run the checks in [Testing](#testing) before opening a pull request.
- Keep the browser, the Pi server and the mock in step with the
  [command protocol](_docs/protocol.md).
- For UI changes, look at the e2e screenshots and follow the honesty and safety
  rules in the [VEIL UI conventions](.claude/skills/veil-ui/SKILL.md).
- For Pi or hardware changes, update the [Pi guide](Robot/RaspberryPi/README.md)
  and the [wiring guide](_docs/pi-pinout.md).

## License

CN360 is released under the [MIT License](LICENSE).
© 2026 Thammasat University TSE.
