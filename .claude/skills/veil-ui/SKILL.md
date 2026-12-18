---
name: veil-ui
description: Conventions for the VEIL operator interface in UI/ (Vite + TypeScript + Three.js + WebXR). Use when changing any screen, design token, 3D scene, robot integration (protocol, WebSocket, WHEP video), or tests under UI/.
---

# VEIL UI conventions

VEIL is the CN360 operator interface. Full docs are in `UI/README.md`. The protocol contract is in `_docs/protocol.md`.

## Before you finish any change
Run these from `UI/`:
- `npm test`
- `npm run build`
- `node tests/e2e/smoke.mjs` (Chromium + axe, writes screenshots to `tests/e2e/screenshots/`)

Look at the screenshots for any visual change.

## Honesty rules (never break)
- Label every content source: `SIMULATED`, `PRERECORDED`, `LIVE` or `NO SIGNAL`.
  - Show `LIVE` only when a WebRTC video track has actually arrived.
- Robot identity comes from `HELLO`: `mock` is shown as Simulated, `hardware` as Online. Without HELLO, show "unverified".
- Protocol v1 has no actuator feedback. A test goes `acknowledged` once `ack_seq` covers it, and becomes `passed` only after the operator confirms.
- Never invent metrics: no battery %, no latency derived from 1 Hz STATUS, no sensors outside the protocol.
  - If something is unavailable, disable the control and say why in its `title` or note.

## Safety rules
- Send `DRIVE` only while armed: the desktop toggle, or the XR left-grip dead-man switch.
- Always disarm (`commands.disarm()`) on any of these: link loss, tab hidden, leaving the live screen, XR end.
- Never queue commands while disconnected.
- Preview mode never sends HEAD/DRIVE and never changes robot lighting.

## Architecture boundaries
- `services/` are pure TS, with no DOM except `video.ts` and `capabilities.ts`. They are unit-tested with fakes in `tests/fakes.ts`.
- `app/store.ts` is the single state. Update one slice with `store.patch(slice, partial)`.
  - Screens render through `frameThrottle` and `setText` (no framework).
- `app/session.ts` owns the connection singletons. Screens borrow them and never construct their own.
- `three/` modules must release GPU resources in `dispose()` (`disposeTree` + `handle.dispose()`).
  - Screens call dispose in `unmount()`.
- New 3D screens must be lazy-loaded in `main.ts`, so the landing page ships without three.js.

## Design tokens (`src/styles/tokens.css`)
- Identity: Thai contemporary, monochrome glass. Full rationale in `_docs/veil-redesign.md`.
- Palette:
  - Surfaces: `--veil-black` #050505, glass panels (`--veil-panel`); light `--paper` only for Discover and the brand sheet.
  - Content: `--veil-pearl`, `--veil-silver`, `--veil-grey`.
  - Accent: gold + maroon (`cockpit/palette.ts`); keep it for emphasis and state, not decoration.
- Modes: DRIVE = sit in the cockpit room. VEIL = be the robot: optics fixed to the eyes, the real pan/tilt head (±80°) follows the headset, only the camera image moves.
  - Status: `--veil-ok`, `--veil-warn`, `--veil-err` (desaturated, status only).
  - `--veil-sim` is always paired with a dashed border.
  - Thai colours (`--thai-*`) only for illustration, Lom's scarf, textures and 3D — never controls or text.
- No neon, no purple/blue gradients, no extra cards.
- Panels (`.panel`) are used only where they hold controls or readouts. Their heading marker is the Prajam Yam diamond.
- Type:
  - Inter Variable + IBM Plex Sans Thai (bundled, no CDN). Mark Thai text with `lang="th"`.
  - Uppercase micro labels via `.label`; telemetry in `.mono` with tabular numbers.
- Components:
  - `.btn` (pill) with `--primary`, `--lg`, `--sm`, `--quiet`, `--danger`, `--stop` (emergency stop), and `--ink` / `--paper` on light surfaces.
  - `pill(text, tone)` with tone `ok|warn|err|idle|sim`.
  - `.kv` for key/value readouts.
  - `.source-badge` for content source.
  - `companionCard()` in `screens/shared.ts` for Lom.
- Motion: use `--veil-fast` / `--veil-med` / `--veil-slow` (zeroed under reduced motion). Animate only to show state, plus Lom's idle (breathing, blinking), which is off under reduced motion.

## Lom, the companion (`src/brand/`, `services/companion.ts`)
- Lom is presentation only. It never sends commands, never reads hardware directly, and never shows a number of its own.
- Everything Lom says comes from `companionLine(state, caps)`. Add a situation there, with a test, not in a screen.
- Draw Lom only through `mascot()` / `setMascot()` (2D) or `buildMascot3D()` (3D), so proportions stay consistent.
- Never place Lom over a camera feed, a control or a safety readout. In 3D it appears only in the simulated preview, never in live.
- On phones the tab bar is the screen nav. Keep touch targets ≥ 44 px.

## Language (`src/app/i18n.ts`)
- English is the default. Use `tr(en, th)` for navigation, Discover, Lom, Report and toasts. Switching remounts the current screen.
- Keep telemetry, protocol terms (DRIVE, STATUS, HEAD, WebRTC) and hardware names in English.
- Mark Thai text with `lang="th"` so IBM Plex Sans Thai applies.

## Three.js / WebXR
- Units in the robot model: 1 = 10 cm, and the front faces +Z.
- `PARTS` in `three/parts.ts` lists only hardware that appears in the Docs BOM.
- When a GLTF replaces the model, keep the same PartId → anchor/mesh mapping.
- `ImmersiveView` is the single scene for desktop and XR.
  - Use the `local` reference space; the viewer is at the origin at robot-camera height.
  - Enter XR only from a user click, through `enterXR()`.
- Head convention, kept from the Unity prototype: yaw + = right, pitch + = down. Convert with `quatToHead`.
  - Clamp with `LIMITS`.
