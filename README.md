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
| **DRIVE** | Sit in the cockpit and drive the RoverC. The robot camera stays on the cockpit wall; the right stick tilts the camera. |
| **VEIL** | Become the robot. The optics stay fixed in front of your eyes and only the robot camera image moves. In VR the real head follows your head automatically: yaw → pan, pitch → tilt, both ±80°. Use **PAUSE HEAD / RESUME HEAD** to freeze or resume. On desktop, drag to aim the head. |

Head-follow requires a visible, tracked VR session and a robot that reports a pan/tilt head (or the mock). Tracking loss, E-STOP or link loss stops the mapping; it resumes when tracking returns. Head motion never turns the base. Servo angles are commanded only, because protocol v1 has no joint feedback. See the [embodiment and asset guide](_docs/veil-embodiment.md).

| Action | Desktop | PICO 4 |
| --- | --- | --- |
| Drive | Hold `W/A/S/D` | Hold either grip, left stick move/slide, right stick rotate |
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

Issues and pull requests are welcome. Include the hardware or simulator you
used, the steps to reproduce the change, and the expected and observed results.
Before opening a pull request, run the same checks as CI:

```bash
npm --prefix UI ci
npm --prefix UI run build
npm --prefix UI test
python -m unittest discover -s TestTools
python -m unittest discover -s Robot/RaspberryPi/tests
python -m unittest discover -s Robot/ESP32/tests
```

Never commit Wi-Fi credentials, TLS keys or `.env` files; copy the `*.example`
files instead. Report security issues privately to the maintainers rather than
in a public issue.

## License

CN360 is released under the [MIT License](LICENSE).
© 2026 Thammasat University TSE.
