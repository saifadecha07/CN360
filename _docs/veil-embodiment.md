# VEIL embodiment

[Stage 2.2 assets, source files and current verification](veil-thai-futurism.md) extend the Stage 2.1 baseline recorded below.

## Stage 0 · Repository audit

| Area | Existing implementation and implication |
| --- | --- |
| App | TypeScript, Vite and Three.js. The browser router opens the existing drive room, which owns the observable store, cockpit view, services and teardown. There is one WebXR renderer and no separate Unity runtime in this checkout. |
| Rendering | DRIVE uses hand-built pavilion and cockpit meshes, Canvas2D instrument textures, an environment map and a WebRTC video texture. The previous VEIL arrangement kept the cockpit and moved the feed with the viewer. The prior desktop and mobile captures are under the repository's `veil-ui-multi-angle` folder. |
| Assets | The runtime identity is authored in `UI/src/brand`, `cockpit/palette.ts` and procedural texture modules. Repository inventory found screenshot references plus documentation imagery, with no production Blender, glTF or sound library. Blender 5.3 is available locally and Three.js has a GLB loader. |
| Robot | The Pi owns the WebSocket lease, health endpoints and USB RoverC commands. HEAD carries commanded pan (yaw) and tilt (pitch), each ±80°; the base moves only on DRIVE. STATUS provides battery voltage and command acknowledgement. Camera video comes via MediaMTX/WHEP or the existing authorized remote source. |
| Hardware | Documented configuration is Raspberry Pi 4, CSI camera and a pan/tilt servo head (GPIO 12/13) on a RoverC/M5StickC mecanum chassis. There is no measured wheel speed, joint angle, base pose, arm, depth, or ranging telemetry in protocol v1. |
| Audio | The existing XR input layer synthesizes a tactile click and uses controller haptics when exposed. No ElevenLabs integration, connector or configured environment credential was found. |
| XR | Local reference space, headset pose, controller rays, direct press targets and grip deadman already exist. Hardware verification requires a PICO browser on HTTPS. |
| Performance | Existing cockpit geometry and world-space canvas panels are expensive relative to the new scene's needs. Keep VEIL in the same renderer, hide inactive scene content, batch static mesh material groups, throttle canvas uploads and avoid shadows and post effects. |

The implementation sequence is isolated perception and command authorization, Blender art and surface integration, state-driven motion and audio, then mock-only browser checks and a headset acceptance pass when hardware is available.

## Stage 1 · Perception and control

- `embodimentScene.ts` renders the optics, link ownership, battery from fresh STATUS, health warnings and a separate body-state view. The shared video texture fits the decoded aspect ratio. Disconnected, blocked, offline, reconnecting and simulation states use explicit status text.
- `cockpitRoom.ts` isolates the DRIVE and perception geometry while preserving the shared route, session, renderer, tour, XR guide, and video pipeline. The DRIVE tour can still be opened from the browser companion.
- `safetyController.ts` and `commandLoop.ts` engage head-follow automatically on the first tracked headset pose in VEIL, with **PAUSE HEAD / RESUME HEAD** as a toggle. Tracking loss, stale render frames, mode changes, E-STOP and link loss disengage mapping; recovered tracking re-engages it unless paused. Gripping to drive keeps the head following. Existing server ownership and watchdogs are preserved.
- Keyboard and DOM motion controls are disabled during XR. The DOM keeps diagnostics and emergency stop available.

## Stage 2 · 3D art

| Source or export | Contents |
| --- | --- |
| `UI/assets/veil/embodiment.blend` | Editable optical baffle, gasket, fasteners, cast ribs, isolation chamber and RoverC assembly. |
| `UI/assets/veil/build_assets.py` | Rebuilds the Blender scene and both exports using `blender --background --python UI/assets/veil/build_assets.py`. |
| `UI/public/veil/optical-chamber.glb` | 6,388 triangles, four material primitives, UVs and embedded graphite texture. |
| `UI/public/veil/rover-topology.glb` | 10,688 triangles, eight material primitives and a separate camera articulation pivot. |

Graphite, steel, polymer, bronze, board and lens materials are defined in the source. The graphite base-color texture is generated from seeded machining grain, packed in Blender and embedded in the GLBs. The model describes documented component topology with representative proportions. The robot protocol has no measured body or actuator feedback. Camera articulation shows the commanded pan/tilt target only while follow is active.

## Stage 3 · Identity, motion and sound

- The shared VEIL seal and precisely typeset wordmark identify the offline optics. The chamber is rendered geometry with no background image. The aperture uses live camera frames when available.
- The optical shutter clears on VEIL entry and camera acquisition. The rail indicator briefly brightens on acquisition. The shutter and indicator animation respect reduced-motion settings. Health warnings and body state come from the app store.
- `embodimentAudio.ts` synthesizes entry, exit, acquisition, loss, warning, error and command-acknowledgement cues. Audio starts muted and is enabled with **Sound off** or the volume slider. A cue replaces any preceding cue. Existing controller haptics remain capability-gated.
- The built-in image service returned a usage-limit error. Prompt for a replacement material texture: “Square seamless tile, original VEIL robotics material base color texture. Orthographic macro scan of fine dark graphite bead-blasted anodized aluminum with faint linear machining grain, neutral charcoal monochrome, even flat diffuse lighting and very subtle low contrast grain. Edge-to-edge single material, equal brightness across entire tile, no seams, panels, objects, letters, logos, dramatic shadows, reflections or highlights. Intended as UV-mapped surface on camera chamber mechanical housing.”
- ElevenLabs has no configured access here. Suggested SFX prompts: “Two quiet pitched relay tones, rising, 300 ms total, dry close-miked machine interface, no reverb or voice” for acquisition. Use the descending pair for loss. “Single damped mechanical detent, dry, 100 ms” for acknowledgement. “Two muted low metallic tones, 350 ms, distinct from acquisition, no alarm siren” for warning. “Sealed electronics enclosure, steady soft low hum, seamless 12-second loop, no clicks” for optional ambience. Optional voice lines are “Visual sensors online”, “Signal lost”, and “Power fault”. Export short mono source clips and audition each at headset volume before integration.

## Stage 4 · XR acceptance

Start on HTTPS in PICO Browser with the mock bridge. Select VEIL and enter VR. Verify seated framing, both controllers, the guide, trigger rays, the near-field **TEST INPUT** pad, and actuator-supported haptics. Inspect mock traffic while turning the head before engaging follow, then hold and release follow, interrupt tracking and switch modes. Verify that each interruption requires a new intentional hold. PICO hardware, physical camera and motion validation remain separate from the browser and protocol tests.

## Stage 5 · Quality and performance

Use the mock WebSocket bridge for desktop and mobile capture and wire checks. Run `npm run build`, `npm test`, and `node tests/e2e/smoke.mjs` from `UI`. To capture views, set `VEIL_SCREENSHOTS` to a writable directory. The smoke test confirms the GLBs load on both viewports. The live headset acceptance pass still needs PICO frame timing, draw-call inspection in the actual XR session, haptic and audio checks, and a real camera check with the robot stationary. No physical commands should be sent during art inspection.

The production build passed, and all 156 automated UI tests passed across 21 files. Chromium smoke passed at 1440 × 900 and 390 × 844 against the local mock. The browser tests verified discovery, exclusive ownership, DRIVE and stop commands on the mock, passive VEIL look, sound toggle, asset delivery and the return to discovery. A separate browser-only WebRTC loopback delivered a decoded 4:3 test chart into the aperture and then verified the offline state. The mock and loopback runs used no physical robot.
