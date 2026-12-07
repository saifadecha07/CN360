# CN360 Project Structure

The operator interface is **VEIL** — an immersive 3D VR robotics control room served by the Raspberry Pi (`https://<pi>:8443`) or Vercel (`https://veil-rho-six.vercel.app`) and opened in the PICO 4 browser (WebXR) or a desktop browser (Desktop Simulator). See [plan.md](plan.md) and [README.md](README.md) for the roadmap and full system overview.

Items marked `(planned)` do not exist yet; `(empty)` exist but have no content; `(generated)` are build outputs ignored by git.

```text
CN360/
├── README.md                              Project overview, VR Cockpit, Pi & PICO 4 setup, safety & tests
├── PROJECT_STRUCTURE.md                   Complete repository file map (this file)
├── plan.md                                Roadmap by phase
├── WORKING_PROCESS.md                     Team roles, shared constants, and integration process
├── .github/
│   └── workflows/
│       └── deploy-ui.yml                  GitHub Actions CI (npm test + npm run build) & Pages deploy on main
├── .claude/skills/
│   ├── veil-ui/SKILL.md                   Conventions for UI/
│   ├── cn360-robot/SKILL.md               Conventions for Robot/ and TestTools/
│   └── codebase-design/                   Design review guidelines
├── _docs/                                 All project documentation, hardware BOM & streaming guides
│   ├── README.md                          Documentation index
│   ├── AUG.pdf
│   ├── อุปกรณ์เพิ่มเติม.pdf
│   ├── RP-008341-DS-1-raspberry-pi-4-datasheet.pdf
│   ├── hardware.md                        BOM (RoverC base, Pi 4B, Pi Camera), power and wiring overview
│   ├── pi-pinout.md                       Pi pins, I2C addresses (RoverC 0x38, ADS1115 0x48), wheel order
│   ├── system-architecture-map.md         End-to-end architecture map
│   ├── system-design.md                   System design: Pi server, failsafes, front/rear cameras
│   ├── fault-handling.md                  Power/thermal/camera/SD-card fault handling (/health)
│   ├── protocol.md                        CN360 Command Protocol v1 spec (DRIVE, HEAD, LIGHT, STATUS, HELLO)
│   ├── platform-prompt.md                 Team progress-tracking platform prompt
│   ├── veil-redesign.md                   VEIL visual identity & redesign rationale
│   ├── robot 1.5.txt                      Legacy architecture notes (Unity era)
│   ├── presentations/                     Progress slide decks and generator scripts
│   ├── screenshots/                       Historical UI screenshots
│   ├── streaming/                         Remote camera VPS: architecture, deployment, security, troubleshooting
│   └── tinkercad/                         Tinkercad demo circuits only (Uno stand-ins; not real robot wiring)
├── Robot/
│   ├── ESP32/                             M5StickC + RoverC Pro firmware (MicroPython & USB JSON)
│   │   ├── README.md                      Wiring, flashing, calibration, speed modes, limits
│   │   ├── code.py                        MicroPython Wi-Fi/USB TCP firmware with 300 ms failsafe
│   │   ├── roverc.py                      Pure protocol/mecanum/servo math (unit-tested)
│   │   ├── config.example.py              Example Wi-Fi/bridge config
│   │   ├── tests/test_roverc.py           18 unittest cases for parsing, mixing, ramps, servos
│   │   └── roverc_usb/                    Arduino USB JSON firmware for Plug & Play Pi tethering
│   │       ├── README.md
│   │       ├── roverc_usb.ino
│   │       ├── config.example.h
│   │       ├── src/
│   │       └── tests/
│   ├── RaspberryPi/                       Primary onboard robot controller & web/media host
│   │   ├── README.md                      Plug & Play Pi setup, RoverC USB bridge, Cloudflare Tunnel, publisher
│   │   ├── code.py                        aiohttp server: UI/dist, /ws (camera-first + RoverC), /health, /cam/whep
│   │   ├── protocol.py                    Command parsing, clamping, seq gate, mecanum mix
│   │   ├── hardware.py                    Pan/tilt servo (GPIO13 tilt PWM), ACT LED, I2C RoverC & UsbRoverC
│   │   ├── health.py                      /health: under-voltage, temperature, camera server, disk & UI integrity
│   │   ├── mediamtx.yml                   Pi camera -> H.264 -> WebRTC/WHEP on localhost:8889
│   │   ├── install-pi-server.sh           Installs MediaMTX + Pi server + self-signed SAN cert + Wi-Fi profile
│   │   ├── deploy-to-pi.sh                Builds UI/dist and pushes server + UI to a live Pi over SSH
│   │   ├── install-roverc-bridge.sh       Installs Node veil-bridge systemd service
│   │   ├── install-serial-link.sh         Installs USB serial adapter systemd service
│   │   ├── install-publisher.sh           Installs remote RTSPS video publisher service
│   │   ├── serial_link.py                 USB serial <-> loopback TCP adapter
│   │   ├── roverc-bridge.env.example
│   │   ├── serial-link.env.example
│   │   ├── publisher.env.example
│   │   ├── cloudflared/config.yml.example Public HTTPS tunnel config for PICO 4 WebXR
│   │   ├── systemd/                       Systemd unit files (cn360-pi, cn360-mediamtx, plug-and-play, bridge, publisher)
│   │   ├── video_publisher/               RTSPS camera publisher with token auth, backoff & watchdog
│   │   ├── pantilt/                       SG90 pan/tilt prototype (control.py, vr_rtc.html, mediamtx.yml)
│   │   ├── tests/                         unittest suite (test_usb_rover.py, test_video_publisher.py)
│   │   ├── battery.py                     (planned) ADS1115 -> battery_v
│   │   └── requirements.txt               (planned) aiohttp, smbus2 (installer uses apt packages)
│   └── ROS2/
│       └── code.py                        (empty) ROS 2 bridge (future phase)
├── deployment/                            Remote media relay VPS (MediaMTX + Caddy + coturn + health timer)
│   ├── README.md
│   ├── docker-compose.yml
│   ├── .env.example
│   ├── caddy/Caddyfile
│   ├── coturn/turnserver.conf
│   ├── mediamtx/mediamtx.yml
│   ├── scripts/{firewall.sh,healthcheck.sh}
│   └── systemd/veil-media-health.{service,timer}
├── TestTools/
│   ├── test_protocol.py                   pytest/unittest for Robot/RaspberryPi/protocol.py
│   ├── test_health.py                     unittest/pytest for Robot/RaspberryPi/health.py
│   └── ws_monitor.py                      WebSocket protocol traffic monitor
├── UI/                                    VEIL Operator Interface (Vite 8 + TypeScript + Three.js + WebXR)
│   ├── index.html
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts
│   ├── vercel.json                        Vercel production deployment configuration
│   ├── .env.stream.example                Vercel stream auth environment variables
│   ├── README.md                          UI architecture, VR Cockpit, Desktop Simulator & tests
│   ├── api/
│   │   ├── _lib/streamAuth.js             Shared JWT/scrypt/HMAC session & rate-limit auth
│   │   └── stream/{jwks,publish-token,session,token}.js
│   ├── src/
│   │   ├── main.ts                        Robot discovery (.local / 192.168.4.1 / manual IP / 1012 / 1013) & lazy loader
│   │   ├── app/
│   │   │   ├── i18n.ts                    Thai / English localization helpers
│   │   │   ├── router.ts                  Hash router helpers
│   │   │   └── store.ts                   Observable application state store
│   │   ├── brand/                         VEIL logo, icons, Lom mascot SVG, Thai geometric patterns
│   │   ├── cockpit/                       VEIL 3D Fixed VR Cockpit & Shared Control Layer
│   │   │   ├── palette.ts                 Obsidian/Burgundy/Gold/Ivory palette & Canvas2D architectural helpers
│   │   │   ├── headMapper.ts              Relative head pose mapper, smoothing, hardware limits & capability check
│   │   │   ├── safetyController.ts        Shared DRIVE/VEIL mode & E-STOP safety controller (VR + PC)
│   │   │   ├── tourGuide.ts               7-stop Guided Cockpit Tour & VR Controls Guide state controller
│   │   │   ├── panelRenderer.ts           Canvas2D renderers for 3D cockpit displays, VR HUD & controller guide
│   │   │   ├── cockpitRoom.ts             3D fixed control room geometry, displays, desk, E-STOP, beacon & pointer
│   │   │   ├── xrInteraction.ts           PICO 4 WebXR laser raycasting, local 3D controllers, LEDs, haptics & mouse raycast
│   │   │   └── cockpitView.ts             Unified Three.js + WebXR session manager & Desktop Simulator look/zoom
│   │   ├── screens/
│   │   │   └── driveRoom.ts               Cockpit mount, command loop, health monitor, video stream & desktop HUD
│   │   ├── services/
│   │   │   ├── capabilities.ts            Browser WebGL/WebXR/HTTPS/WebRTC capability detection
│   │   │   ├── commandLoop.ts             20 Hz DRIVE/HEAD/LIGHT protocol scheduler & disarm safety
│   │   │   ├── companion.ts               Lom companion message logic
│   │   │   ├── config.ts                  Endpoint & token URL/localStorage resolution
│   │   │   ├── discovery.ts               WebSocket robot probing (available / busy 1013 / not-ready 1012)
│   │   │   ├── hardwareTests.ts           Actuator diagnostic test sequences
│   │   │   ├── health.ts                  GET /health polling monitor
│   │   │   ├── locomotion.ts              Thumbstick shaping, expo curve, gamepad reading & quatToHead
│   │   │   ├── notifications.ts           Session event toast rules
│   │   │   ├── protocol.ts                CN360 Protocol v1 encoder/parser & SeqCounter
│   │   │   ├── readiness.ts               System readiness checklist evaluator
│   │   │   ├── sessionLog.ts              Session event timeline buffer
│   │   │   ├── streamAuth.ts              Direct vs Remote (Vercel JWT) WHEP source selection
│   │   │   ├── transport.ts               RobotLink WebSocket client (1013/4001/takeover/backoff)
│   │   │   ├── video.ts                   WebRTC WHEP client for MediaMTX
│   │   │   └── wireLog.ts                 In-memory protocol frame log
│   │   ├── three/
│   │   │   ├── renderer.ts                Shared WebGLRenderer + PMREM environment + resource disposal
│   │   │   ├── immersiveView.ts           Legacy 360° pavilion view module
│   │   │   ├── pavilion.ts                3D Thai pavilion geometry
│   │   │   ├── crawlspace.ts              Simulated crawlspace preview environment
│   │   │   ├── mascot3d.ts                3D Lom companion model
│   │   │   └── thaiTextures.ts            Procedural Thai inlay CanvasTextures
│   │   ├── styles/veil.css                VEIL UI & Desktop Simulator styles
│   │   └── ui/dom.ts                      Lightweight DOM builder helpers
│   ├── tools/
│   │   ├── mock-robot.mjs                 Simulated Protocol v1 WebSocket server (no video)
│   │   ├── veil-bridge.mjs                HTTP(S)/WSS bridge to M5StickC TCP + static UI server
│   │   ├── roverc-bridge.mjs              Bridge for stock RoverC firmware (:81)
│   │   ├── stream-admin.mjs               Stream JWT/key generator
│   │   └── stream-dev-server.mjs          Local Vercel /api/stream/* stand-in
│   ├── tests/                             20 Vitest suites (149 tests) + Playwright E2E smoke.mjs
│   └── dist/                              (generated) Production build served by Pi & Vercel
└── UnityProjects/                         legacy — original Unity prototype kept for reference
    └── CN360_Robot_Rescue_VR/
```

> Ignored runtime/generated artifacts (`.env.local`, `.vercel/`, `UI/dist/`, `UI/node_modules/`, `*.pem`, `Robot/ESP32/roverc_usb/config.h`, `__pycache__/`, `.pytest_cache/`, `.DS_Store`, `UI/tests/e2e/screenshots/`) are excluded by `.gitignore`.
