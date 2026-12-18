# CN360 · VEIL

VEIL is a browser-based control room for the CN360 rover. A Raspberry Pi serves
the UI, sends wheel commands to an M5StickC + RoverC over USB, and streams its
camera over WebRTC. Use a desktop browser or PICO 4 with WebXR.

## Experimental demonstration

- [Inside VR view Google Drive](https://drive.google.com/file/d/152ehASs4hrufefeKyvVkVomdfznlZn5r/view?usp=sharing)
- [Outside VR view Google Drive](https://drive.google.com/file/d/1-xmq5l68ICTYAPD-uXBnDJUxWU-BITTg/view?usp=drive_link)

## Try it without a robot

Install Node.js 24 and run from the repository root.

```bash
cd UI
npm ci
npm run dev
```

In another terminal, run `npm --prefix UI run mock` from the repository root.
Open [http://localhost:5173](http://localhost:5173). The mock supports discovery
and controls without live video or physical motion.

## Set up the real robot

Follow the [Raspberry Pi installation guide](Robot/RaspberryPi/README.md) and
the [RoverC USB firmware guide](Robot/ESP32/roverc_usb/README.md). Build the UI
once and let the Pi serve it to a device on the same Wi-Fi. For PICO 4, open the
Pi over HTTPS with a certificate that the headset trusts.

| Mode | What it does |
| --- | --- |
| **DRIVE** | Drive manually and adjust camera tilt. The video stays on the cockpit wall. |
| **VEIL** | The video stays in the centre of the view. Looking up/down adjusts the tilt servo. Looking left/right sets a finite turn target for the base. Manual driving pauses head-following. |

VEIL can track a full turn, but the rover currently estimates its base heading
from commanded motion. It has no measured heading feedback, so physical turn
angles can drift. Battery voltage is also unmeasured on the standard setup.

| Action | Desktop | PICO 4 |
| --- | --- | --- |
| Drive | Hold `W/A/S/D` | Hold grip and use the thumbstick |
| Switch mode | `1` / `2` or `M` | Left `X` |
| Recenter | `R` | Right `B` |
| Toggle Pi ACT light | `L` | Right `A` |
| Emergency stop | `Space` or `Esc` | Left `Y` |

Keep the rover on a trusted LAN and test with its wheels clear of the floor.
The Pi's default control endpoint has one active operator and a motor watchdog.
HTTPS identifies the Pi and protects the connection. Operator authentication
requires a separate access-control layer before exposing control beyond the LAN.

## Repository

- [`UI/`](UI/README.md) — Vite, TypeScript, Three.js, WebXR, and a mock robot
- [`Robot/RaspberryPi/`](Robot/RaspberryPi/README.md) — Pi server, camera and systemd installation
- [`Robot/ESP32/roverc_usb/`](Robot/ESP32/roverc_usb/README.md) — firmware for the M5StickC + RoverC
- [`_docs/`](_docs/README.md) — wiring, protocol and troubleshooting
- [`deployment/`](deployment/README.md) — optional off-LAN camera relay

## Contributing

Include the hardware or simulator you used, the steps to reproduce the change,
and the expected and observed results. Run `npm --prefix UI test` and
`npm --prefix UI run build`. Pi tests are documented in the installation guide.

## License status

The maintainers have not selected a project license yet. Check with them about
use and redistribution, including any separately sourced firmware assets.
