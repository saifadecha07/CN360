# VEIL — Virtual Exploration & Immersive Link (`UI/`)

Operator interface for the CN360 remote-presence robot: an **Immersive 3D VR Robotics Control Room** built with Vite, TypeScript, Three.js, and WebXR for **PICO 4** (with a **PC Desktop Simulator** sharing the same control and safety layer).

**Production (Vercel):** https://veil-rho-six.vercel.app

---

## Features Implemented

- **Robot Discovery (`src/main.ts`, `src/services/discovery.ts`):**
  - Probes same-origin `/ws` when served by the Pi, or HTTPS/WSS (`veil.local:8443`, `192.168.4.1:8443`, `veil.local:8765`) when hosted on Vercel.
  - Distinguishes available robots (`HELLO`), busy robots (`1013`), and Pi online without RoverC ready (`1012 RoverC not ready`).
  - Manual IP/Host input + quick presets (`192.168.4.1:8443`, `veil.local:8443`) for networks where Android/PICO OS mDNS `.local` does not resolve.
- **3D Fixed VR Cockpit (`src/cockpit/`):**
  - **Room Architecture (`cockpitRoom.ts`):** Curved Main Panoramic Robot Display, Left Robot Status Display, Right Camera Control Display, Left/Right Side Wall Info Displays (Failsafe Matrix & Wire Telemetry), Overhead Mode/Status Banner, Central 3-Wing Operator Station with physical-style 3D controls, rotating gyroscope, Emergency Stop plunger, seated chair reference, and dark reflective floor.
  - **DRIVE vs VEIL Modes (`safetyController.ts`, `headMapper.ts`):**
    - `DRIVE`: Head tracking only looks around the 3D cockpit; robot movement and camera nudges are controlled via VR controllers, 3D desk buttons, or WASD.
    - `VEIL`: Computes relative head rotation from the recentered reference pose, applies deadzone/smoothing/hardware limits, and sends `HEAD` + yaw commands while honestly reporting hardware pan/tilt capability (`HARDWARE`, `UNSUPPORTED TILT · BASE YAW ONLY`, `SIMULATION`, or `UNVERIFIED`).
  - **PICO 4 WebXR Interaction (`xrInteraction.ts`, `cockpitView.ts`):**
    - Offline-safe local 3D controller models with live glowing Grip/Trigger/Stick indicators, Champagne Gold raycast lasers, hit reticles, and haptic feedback.
    - Mapping: `Trigger` select/hold 3D buttons, `Grip + Thumbstick` dead-man locomotion, `X` toggle mode, `Y` E-STOP, `A` light, `B` recenter.
  - **In-VR Controls Guide & 7-Stop Guided Tour (`tourGuide.ts`, `panelRenderer.ts`):**
    - Interactive 3D PICO 4 controller diagram with live button feedback (auto-shown on VR entry, toggleable via `CONTROLS` or `H`) plus floating In-VR Lower HUD.
    - 7-stop Guided Tour (`TOUR` or `T`) with pulsing 3D beacon ring and guiding arrow above the center gyroscope.
  - **PC Desktop Simulator (`driveRoom.ts`):**
    - Clearly labeled `DESKTOP SIMULATION` (never spoofs PICO 4 connected).
    - Mouse drag look, 3D button click/hold, `WASD` drive, `1/2`/`M` mode switch, `R` recenter, `L` light, `G` gear 1/2, `T` tour, `H` VR controls guide, `Space/Esc` E-STOP, and live **Debug** drawer.

---

## Quick Start

```bash
cd UI
npm install

# Terminal 1: simulated robot (Protocol v1 over WebSocket, no camera)
npm run mock

# Terminal 2: dev server (http://localhost:5173)
npm run dev
```

To develop over HTTPS (for PICO 4 testing against local Vite with `.certs/{key,cert}.pem`):
```bash
VEIL_ROBOT_HOST=192.168.4.1:8443 VEIL_ROBOT_SECURE=1 npm run dev:https
```

---

## Tests & Build

```bash
cd UI
npm run build   # tsc --noEmit && vite build → UI/dist/
npm test        # 20 Vitest files (149 tests)
CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node tests/e2e/smoke.mjs
```
