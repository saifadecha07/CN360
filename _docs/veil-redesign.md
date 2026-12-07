# VEIL redesign — Thai contemporary, mascot-led

This page records the 2026-11 VEIL redesign: what existed, what changed, what didn't, and how each part was verified.
The code is the source of truth. The live brand sheet is the `#/brand` screen.

## 1. Audit (before)

| Area | What was there |
|---|---|
| Stack | Vite + TypeScript, no framework, Three.js 0.186, WebXR. `services/` pure TS with fakes; one `store`; `app/session.ts` owns connections. |
| Screens | Landing `#/`, Command Center `#/command`, Setup Lobby `#/lobby`, Preview/Live `#/immersive`, Camera `#/watch`, Test bench `#/test`. |
| Robot integration | Command Protocol v1 over WebSocket (`DRIVE`, `HEAD`, `LIGHT`, `STATUS`, `HELLO`), 20 Hz command loop, WHEP/WebRTC video (direct or remote via MediaMTX + sign-in), `GET /health`. |
| Safety | DRIVE only while armed (toggle, XR grip dead-man, held button). Disarm on link loss, tab hidden, leaving live, XR end. One zero DRIVE on disarm. Robot-side 300 ms failsafe. Take-over flow for a busy robot. |
| Honesty | Content source always labelled (SIMULATED / PRERECORDED / LIVE / NO SIGNAL). Robot identity from HELLO. Tests are "verified" only by the operator. No invented metrics. |
| Visual system | "Control-room HUD": amber accent on near-black, monospace everywhere, corner brackets. |
| Tests | 108 unit tests, e2e smoke (52 checks incl. axe WCAG AA at desktop + phone). All passing before the change. |

### What Protocol v1 does not provide

There are no missions, waypoints, maps, captured images, object detection or obstacle detection. There are no sensors other than battery voltage, and no battery percentage. The brief asked for Mission Studio, Intelligence and Mission Reports. Building those screens would mean showing data the robot doesn't have, so they were not built. The Session Report (below) is the real subset.

## 2. Information architecture

Every existing route kept its URL and capabilities. Only names, grouping and navigation changed.

| Brief's target | Where it lives now | Status |
|---|---|---|
| Discover | `#/` (redesigned) | Implemented and tested |
| Command Center | `#/command` + Lom's guidance | Implemented and tested |
| Device Explorer | `#/lobby` (renamed from Setup Lobby; preflight lives here) | Implemented and tested |
| Live Operations | `#/immersive?mode=live` + STOP | Implemented and tested (desktop). Not hardware-verified in this pass |
| Immersive VR | `#/immersive` (preview + live, WebXR) | Implemented. Not headset-verified in this pass |
| Mission Reports | `#/report` — Session Report (real events only, JSON export) | Implemented and tested |
| Device Management / diagnostics | `#/test` (Test bench), `#/watch` (Camera) | Pre-existing, restyled, tested |
| Mission Studio | — | Blocked: no mission/waypoint/map data in Protocol v1 |
| Intelligence | — | Blocked: no detection or extra sensors on the robot |
| Settings | `?robot=` / `?whep=` query options (pre-existing) | No settings screen. Out of scope |
| Brand system | `#/brand` | Implemented and tested |

Phone: the screen tabs become a bottom tab bar (7 targets ≥ 44 px). In landscape, the Live view hides the bar so the picture gets the whole screen.

## 3. Brand

- **Tagline:** Be there. From anywhere. — อยู่ตรงนั้นได้ จากทุกที่
- **Mark:** a V folded like fabric. One solid wing and one lighter wing passing behind it (`src/brand/logo.ts`).
- **Interface:** monochrome glass. **No accent colour.** Emphasis comes from contrast, weight and space. Status colours (desaturated green, amber, red) are used only for status.
- **Thai colours:** Indigo `#263B55`, Celadon `#78917B`, Terracotta `#A85F43`, Muted Brass `#B49A66`, Lacquer Red `#8C302C`, Natural Sand `#B7A68E`. They are used only in illustration, Lom's scarf, textures and 3D. Never on controls or text.
- **Type:** Inter Variable + IBM Plex Sans Thai, bundled from npm, so the Pi's offline Wi-Fi access point still works without a CDN. System mono for telemetry only.
- **Surfaces:** light paper for Discover and the brand sheet. Dark glass for everything you operate.

### Thai design sources and where they appear

| Source | Abstracted as | Used in |
|---|---|---|
| Prajam Yam | Quatrefoil on a diamond | Lom's chest emblem, panel heading marker, reticle and crosshair centre, VR floor inlay |
| Kanok | One swept flame-leaf curve | Lom's crown fin (signature silhouette), river currents on Discover |
| Mudmee / Pha Khao Ma | Stepped ikat diamond weave | Lom's scarf |
| Ventilation lattice (ช่องลม) | Square grille with a cross | Lom's back, VR pavilion screens, camera "no signal" texture |
| Dok Phikun | Eight-petal blossom | Success moments only |
| Limestone karst, river mist | Layered grey silhouettes | Discover background |
| Black lacquer, brushed silver, brass | Materials | Scarf, ear pods, emblem, VR floor and lattice |

There are no temple postcards or costume details. Each motif is reduced to line or geometry at low opacity.

## 4. Lom (ลม), the VEIL companion

**Role.** Lom welcomes, explains and guides. **Lom is never the robot.** The 3D model in Device Explorer remains the real hardware. Lom never sends commands, never reads hardware directly, and never shows a number of its own.

**Character.** It has a wide white ceramic capsule head (1.2 : 1), a glossy black face display with light-glyph eyes and no mouth, and a single swept Kanok-flame fin on the crown. The fin makes it readable in solid black. It also has brushed-silver ear pods, an egg torso with a Prajam Yam emblem, short feet, and a Mudmee-woven scarf (black lacquer or indigo, brass edge) that flows like wind. The back has a ventilation-lattice grille.

**System.** It is drawn by one parametric SVG (`src/brand/mascot.ts`): 4 views (front, three-quarter, side, back) × 8 poses (idle, standing, wave, welcome, think, explore, warn, success). The 3D version (`src/three/mascot3d.ts`) follows the same proportions.

**Behaviour.** What Lom says comes from `companionLine(state, caps)` (`src/services/companion.ts`), in this priority order:

1. Driving is armed.
2. The link was refused (busy, or control taken).
3. The robot is unreachable.
4. Connecting.
5. The robot reports an error.
6. All required checks pass.
7. The next blocking check (camera, then pan/tilt, then telemetry).
8. Robot warnings.
9. Connected (simulated or hardware).

Text is in English with a Thai line. Lom's only action is a link to another screen.

**Motion.**

- Breathing (4.8 s), blinking (every 5.2 s), wave (3 cycles), thinking dots, a glance while exploring, and blossoms on success.
- All of it is off under `prefers-reduced-motion`.
- In VR, Lom stands still beside you. Its only motion is a slow idle sway.

**Placement rules.**

- Never over a camera feed, a control or a safety readout.
- In VR, only in the **simulated** 360° preview: standing to the left, toggleable ("Lom: shown / hidden").
- Never in the live view.

## 5. Implementation summary

**Design system**

- Tokens and the full stylesheet were rewritten. Every class name is kept, so screens and tests keep working.
- Panels are glass with the Prajam Yam marker, buttons are pills, there are new `--stop`, `--ink` and `--paper` button variants, and there is a bottom tab bar on phones.

**Desktop**

- Discover was redesigned.
- The Command Center gained Lom.
- The Lobby was renamed Device Explorer.
- The Session Report and Brand screens are new.

**VR / 3D**

- Live mode is framed by a still, dark pavilion (`src/three/pavilion.ts`) in place of the wireframe sphere. It is unlit and static for comfort.
- The in-headset HUD and the NO SIGNAL texture are now monochrome.
- Lom stands in the simulated preview.
- XR input, head mapping, the dead-man grip and the A/B/Y buttons are unchanged.

**Second pass**

- **Command Center:** a "Recent events" panel (the last five real events, linked to the Report).
- **Notifications:** toasts for link lost/recovered, video lost/recovered, and robot errors and their clearing. The rules live in `services/notifications.ts` and are unit-tested. Routine events (first connect, HELLO update, tests, light, arming) stay in the timeline only. Toasts sit bottom-left, or top-left on immersive screens, never over STOP or the controls.
- **Loading:** lazy screens show Lom thinking if the code takes more than 180 ms to load.
- **Device Explorer:** Lom joins the overview. Lom never suggests the screen you're already on.
- **Live / 360°:** a **Guide** button (key G) shows Lom on request only.
- **VR:** a world-locked panel 55° to the left shows the real preflight checklist and Lom's line. HTML is invisible in a headset. The panel follows recenter and never covers the feed.
- **Robot stage floor:** a Prajam Yam inlay band, the same motif as the VR pavilion (`three/thaiTextures.ts`).
- **Test bench:** the STOP button uses the shared emergency-stop style. Its behaviour is unchanged: disabled while driving isn't armed.
- **Phone landscape on Live:** the control panel stays reachable as a compact, scrollable panel above STOP.
- **Fixes:** the pavilion floor no longer writes depth, so it can never hide the live screen. The favicon and `theme-color` match the new mark.

**Thai interface (third pass)**

- **Switch:** an EN / ไทย button in the top bar and on Discover. It is a per-device choice (localStorage, falling back to English when storage is blocked), and the document `lang` follows it.
- **Translated:** navigation, the Discover page, Lom (Thai title and body first, English as the secondary line), Report headings and toasts.
- **Kept in English on purpose:** telemetry, protocol terms (DRIVE, STATUS, WebRTC) and hardware names, so they match the robot docs and the wire log.
- **Fixes:**
  - The video retry loop no longer floods the timeline: a repeated outcome is logged once.
  - The toasts, the timeline and Recent events now follow new events by id. Before, they would have frozen once the 500-event cap was reached.

**Emergency stop**

- Live Ops gained an always-enabled **STOP** button.
- It calls the existing `commands.disarm()`, which clears the armed state and sends one zero `DRIVE`. It also turns off "Camera follows view".
- No new protocol messages were added.

## 6. Hardware preservation report

| Item | Changed? |
|---|---|
| Protocol v1 encoding, limits, sequence numbers | No (`services/protocol.ts` untouched) |
| WebSocket transport, reconnect, take-over | No |
| 20 Hz command loop, arming, disarm and zero DRIVE | No. STOP reuses `disarm()` |
| XR input mapping, dead-man grip, head clamping | No |
| WHEP video, remote sign-in, `/health` | No |
| Robot software, firmware, pin mappings (`Robot/`) | Not touched by this redesign |
| Honesty labels (SIMULATED / LIVE / NO SIGNAL, HELLO identity) | Kept. Covered by the smoke test |
| Mock data in production | None. Lom and the report derive from real state only |

## 7. Verification (this pass)

| Check | Result |
|---|---|
| `npm test` (vitest) | 19 files, 137 tests passed (108 before + 29 new: companion, session log, notifications, brand generators, i18n) |
| `npm run build` (tsc + vite) | Passed |
| `node tests/e2e/smoke.mjs` (Chromium, mock robot, axe WCAG 2.1 AA) | 68/68 passed (includes the Thai switch and an a11y audit in Thai) at 1440 × 900 and 390 × 844. Adds report and brand checks, plus an end-to-end link-loss check: the mock robot is stopped, then the toast and Lom's warning are expected |
| XR side panel drawing | Rendered in Chromium via `drawInfoPanel()` and checked visually. Its placement in a headset is not verified |
| Real robot (Pi, RoverC, camera) | **Not tested in this pass** |
| PICO headset (WebXR immersive, controllers) | **Not tested in this pass**: no headset available. The XR code path changed only in visuals (HUD texture, environment, preview mascot) |

## 8. Known limitations

- Mission Studio, Intelligence, maps, waypoints, captured images and object detection are blocked. They need robot-side capability first.
- Hand tracking, gaze selection and voice input are not implemented. Adding new input paths that can reach DRIVE needs a safety design first.
- The 3D Lom is made from primitives, not a sculpted asset. The 2D SVG is the reference.
- The Session Report lives in tab memory only. It is not stored on the robot.
- Thai covers navigation, Discover, Lom, the Report and toasts. Instrument panels and the test bench stay in English, and the brand sheet is English with Thai lines.
- There is no Settings screen. Robot and stream selection stay as `?robot=` / `?whep=`.
