# RoverC / M5StickC firmware and Wi-Fi bridge

Drive an M5Stack **RoverC** (or RoverC-Pro) from VEIL with the PICO 4
thumbstick. A Raspberry Pi runs the bridge and serves the UI. The current setup
plugs the M5StickC into the Pi with **USB**; Wi-Fi TCP is still supported when
the stick should be untethered. The browser can be on the LAN or reach the Pi
through a Cloudflare Tunnel for HTTPS/WebXR.

```text
PICO 4 / PC browser
   │  WebSocket /ws      +  HTTPS page (needed for WebXR)
   ▼
Raspberry Pi: UI/tools/veil-bridge.mjs
   │  USB serial (current)  or  TCP :8766 (Wi-Fi)
   ▼
M5StickC Plus/Plus2 + RoverC      (Robot/ESP32/code.py)
   │  I2C 0x38
   ▼
4 mecanum motors + 2 servos
```

Why not connect the browser straight to the M5StickC? WebXR needs HTTPS, and an
HTTPS page cannot open a plain `ws://` socket to the robot (mixed content). The
bridge keeps the page and `/ws` on one HTTPS origin. Protocol v1 is unchanged.

## Files

| File | Purpose |
|---|---|
| `code.py` | MicroPython firmware: Wi-Fi TCP client, command parser, motors, servos, light, failsafe, STATUS/HELLO |
| `roverc.py` | Pure protocol + mecanum + servo calibration math (testable on a PC) |
| `config.example.py` | Wi-Fi, bridge address, I2C pins, servo calibration |
| `tests/test_roverc.py` | CPython unit tests for `roverc.py` |

## Hardware

| Item | Detail |
|---|---|
| Base | M5Stack RoverC / RoverC-Pro (SKU K036/K036-B), 4 mecanum wheels |
| MCU | M5StickC Plus or Plus2, MicroPython |
| RoverC I2C | address `0x38`, **SDA G0, SCL G26**, 400 kHz |
| Motor registers | `0x00..0x03`, INT8 `-127..127` (M1..M4) |
| Servo registers | `0x10..0x11`, UINT8 `0..180` (port 0 = pan, 1 = tilt) |
| Battery (AXP192) | internal bus **SDA G21, SCL G22**, register `0x78` |
| Lamp | **none on the base.** Wire a Grove LED/MOSFET to a free pin and set `LED_PIN` |

The official mixing is used: `setSpeed(x = strafe, y = forward, z = rotate)`.
The protocol has no strafe, so `x = 0`.

## 1. Flash and configure

1. Flash MicroPython to the M5StickC (M5Burner/UIFlow or the official build).
2. Copy `config.example.py` to `config.py` (gitignored) and edit:
   - `LINK_MODE` = `"usb"` when the M5StickC is plugged into the Pi, or `"wifi"`
   - `ROVER_TOKEN` = same value as `VEIL_ROVER_TOKEN` on the Pi. Required when
     the bridge has a token configured; leave empty only on a fully trusted link.
   - Wi-Fi only: `WIFI_SSID`, `WIFI_PASSWORD`, `BRIDGE_HOST` = Pi's LAN IP,
     `BRIDGE_PORT` = `8766`
3. Upload the files. With [`mpremote`](https://docs.micropython.org/en/latest/reference/mpremote.html):

```bash
cd "<repo>"
mpremote cp Robot/ESP32/roverc.py   :roverc.py
mpremote cp Robot/ESP32/code.py     :main.py
mpremote cp Robot/ESP32/config.py   :config.py
mpremote reset
```

`code.py` is copied as `main.py` so the board runs it on boot. If your firmware
expects `code.py`, copy it under that name instead.

The serial console prints the Wi-Fi IP and `Bridge connected: …`. If the RoverC
base is not found, it prints `RoverC not found at 0x38` — re-seat the stick and
check that the I2C pins are G0/G26.

## 2. Run the bridge (Raspberry Pi)

On the Pi, from the repo root:

```bash
cd UI && npm ci && npm run build && cd ..
sudo Robot/RaspberryPi/install-roverc-bridge.sh
sudoedit /etc/veil-bridge/bridge.env    # VEIL_BRIDGE_TOKEN + VEIL_ROVER_TOKEN
sudo systemctl restart veil-roverc-bridge

# USB: install the serial ⇄ TCP adapter
sudo Robot/RaspberryPi/install-serial-link.sh
sudoedit /etc/veil-serial-link/link.env # SERIAL_PORT=/dev/ttyUSB0 or /dev/ttyACM0
sudo systemctl restart veil-serial-link
journalctl -u veil-roverc-bridge -u veil-serial-link -f
```

Open `http://<pi-ip>:8765/#/test` and sign in with `VEIL_BRIDGE_TOKEN`. In USB
mode the M5StickC is plugged into the Pi and no `BRIDGE_HOST` is needed. Full Pi
setup, serial port names, Wi-Fi mode and Cloudflare Tunnel: [Robot/RaspberryPi/README.md](../RaspberryPi/README.md).

### On a laptop instead (development)

From `UI/`:

```bash
npm install
npm run build

# UI-only, no hardware: serves dist/ and a clearly-labelled mock robot
npm run bridge -- --mock

# USB via a local adapter: keep the bridge on loopback, then run
#   python3 Robot/RaspberryPi/serial_link.py --serial /dev/ttyUSB0
npm run bridge

# Wi-Fi: the M5StickC dials this host on tcp://0.0.0.0:8766
npm run bridge -- --rover-host 0.0.0.0
```

Open the printed URL:

- desktop: `http://<computer-ip>:8765/#/test`
- PICO: HTTPS is required for WebXR. Generate a certificate for the LAN IP and
  restart the bridge with it:

```bash
mkdir -p certs
# Option A: mkcert (trusted locally)
mkcert -cert-file certs/cert.pem -key-file certs/key.pem 192.168.1.10 localhost

# Option B: openssl (self-signed; accept the warning in the browser)
openssl req -x509 -newkey rsa:2048 -nodes -days 365 \
  -keyout certs/key.pem -out certs/cert.pem \
  -subj "/CN=veil.local" \
  -addext "subjectAltName=IP:192.168.1.10"

npm run bridge -- --cert certs/cert.pem --key certs/key.pem
# then open https://192.168.1.10:8765
```

`certs/` and `*.pem` are gitignored. Never commit a key.

### Control from outside the LAN

Put a Cloudflare Tunnel on the Pi; the browser uses HTTPS/WSS and the rover stays
on the Pi's LAN:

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

Then `https://rover.example.com/#/test` works on the desktop and PICO. Do **not**
forward TCP 8766 from the router. Full steps, Vercel-UI option and limits:
[Robot/RaspberryPi/README.md](../RaspberryPi/README.md).

### Developing with Vite

Two terminals, no rebuild per change:

```bash
# terminal 1 — bridge only; Vite serves the UI and proxies /ws
npm run bridge -- --no-ui --mock      # or without --mock for hardware

# terminal 2
npm run dev                           # http://localhost:5173
```

Vite proxies `/ws` to `localhost:8765` by default. For a bridge on another
machine: `VEIL_ROBOT_HOST=192.168.1.10:8765 npm run dev`.

### Bridge options

| Option | Default | Meaning |
|---|---|---|
| `--port` | `8765` | HTTP/HTTPS + WebSocket port |
| `--host` | `0.0.0.0` | bind address for HTTP/WS |
| `--rover-host` | `0.0.0.0` | bind address for the rover TCP listener |
| `--rover-port` | `8766` | TCP port the M5StickC connects to |
| `--dist` | `UI/dist` | static UI build to serve |
| `--cert`, `--key` | — | enable HTTPS/WSS (required for PICO WebXR) |
| `--mock` | off | no rover; `HELLO` says `mock`, battery is fake |
| `--no-ui` | off | `/ws` + `/healthz` only (use with Vite) |
| `--rover-timeout` | `6000` | close the operator if the rover is silent this long |
| `--quiet` | off | suppress state logs |

Environment variables:

| Variable | Meaning |
|---|---|
| `VEIL_BRIDGE_TOKEN` | Require sign-in at `/login` before serving the UI or `/ws`. 24+ chars. |
| `VEIL_ROVER_TOKEN` | Require `AUTH,<token>` as the rover's first TCP line. 24+ chars. |
| `VEIL_BRIDGE_ALLOW_ORIGIN` | Extra browser origins allowed to open `/ws`, comma-separated (e.g. the Vercel UI). Same-origin needs nothing. |

`GET /healthz` returns `{ ok, mock, rover, roverVersion, operator, uptimeSec }`.

The bridge allows **one operator** and **one rover**. A second operator is closed
with `1013`; a missing rover closes the operator with `1013 RoverC not connected`.
With `VEIL_BRIDGE_TOKEN` set, the operator must sign in first; the session cookie
is HttpOnly and lasts 12 hours. A rover that does not send the matching `AUTH`
line within 5 s is disconnected before any command can reach it.

It does **not** fabricate battery values, video, or status, and it does not inject
its own DRIVE stream: the firmware's 300 ms watchdog is the authoritative stop.

## 3. Test and drive

### Test bench (`#/test`)

- Link, source, server version, endpoint, attempt, last error
- Battery / last STATUS / commands sent / robot ack / ack lag
- Big pointer joystick: **Arm driving** first, then drag; release stops
- D-pad buttons and WASD, `Shift` high torque
- Pan/tilt sliders + `Send HEAD now` / `Centre`
- Light slider + night mode (acknowledged even without a lamp)
- Motor pulse, servo sweep, light test + operator confirmation
- Controller input panel (desktop gamepads; XR raw axes are in the VR HUD)
- Exact TX/RX protocol log

### PICO 4 live VR

1. Open `https://<bridge-host>/#/immersive?mode=live` in PICO Browser
   (`<bridge-host>` is the Pi's LAN IP with the local certificate, or the tunnel hostname such as `rover.example.com`).
2. Accept the certificate warning if using a self-signed cert.
3. Press **ENTER VR**.
4. **Hold the left grip** (dead-man), then move the thumbstick.
   The HUD shows `Stick x / y · GRIP · left` and `DRIVING`.
5. Release the grip to stop. `Y` exits, `B` recenters, `A` toggles light.

The thumbstick reader accepts both `axes[2..3]` (xr-standard) and `axes[0..1]`
(runtimes that expose only that layout), so PICO firmware differences do not
silently disable driving.

## Servo calibration

Defaults are `center = 90`, `yaw gain = 0.5`, `pitch gain = 1.0`, no invert.
With the camera centred mechanically:

1. Send `HEAD,<seq>,0,0,0` and set `YAW_SERVO_CENTER` / `PITCH_SERVO_CENTER`
   until the camera points straight ahead.
2. Send `HEAD,<seq>,90,45,0` and adjust the gains so the servos reach their
   mechanical limits without buzzing or hitting the bracket.
3. If a direction is reversed, set `*_SERVO_INVERT = True`.

The RoverC has two servo channels; `roll` is parsed and clamped but has no
third axis to drive.

## Safety behaviour

| Situation | What happens |
|---|---|
| No `DRIVE` for 300 ms while moving | Firmware stops the motors immediately (`FAILSAFE`) |
| TCP link drops / bridge closes | `stop()` on the firmware; UI disarms |
| Operator tab hidden / leaves screen | UI sends one zero DRIVE and disarms |
| Dead-man released in VR | UI disarms; firmware failsafe also stops |
| Motor direction reverses | Firmware brakes through zero first (RoverC brown-out protection) |
| Second operator / no rover | Bridge closes with `1013`; VEIL never shows a fake link |
| Battery unavailable | Firmware sends `0.00 V`; VEIL shows `—`, not an invented percentage |

## Honest limits

- **No lamp on the RoverC base.** `LIGHT` is acknowledged but only does something
  if `LED_PIN`/`IR_PIN` is wired.
- **Battery** is read on AXP192 (M5StickC Plus). AXP2101 / Plus2 is not supported
  yet; set `BATTERY_SENSOR = "none"` and expect `—`.
- **Video is not part of this bridge.** The live camera still comes from the
  WHEP publisher (`Docs/streaming/`). Without a stream the live screen honestly
  shows NO SIGNAL; the test bench and driving still work.
- **No strafe.** Protocol v1 has only linear + angular, so mecanum lateral
  movement is not exposed (the robot can still turn in place).
- **No actuator feedback.** A test is acknowledged when `ack_seq` covers it;
  it is verified only after the operator confirms movement.

## Tests

```bash
# pure firmware math (CPython, no board)
python3 -m unittest discover -s Robot/ESP32/tests -v

# bridge integration: real process + fake rover + real WebSocket
cd UI && npm test
```
