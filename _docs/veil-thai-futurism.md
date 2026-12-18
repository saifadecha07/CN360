# VEIL Stage 2.2 · Thai Futurism

The optical register ties the embodiment scene to the rover. Four crowned retaining lands surround the CSI lens. Their silhouette forms the VEIL seal and briefly opens on entry or camera acquisition. The body diagram turns the lens toward the seated operator. Camera tilt continues to represent the commanded target during an authorized hold.

![Production rover in three-quarter view](screenshots/stage-2.2/rover-front.jpg)

## Design references and decisions

| Reference | Construction decision |
| --- | --- |
| Prajam Yam, ลายประจำยาม | Fourfold symmetry sets the spacing of the retaining lands. Gaps expose the underlying cylindrical housing. A single champagne index indicates orientation. [Siam Society, *Recreation of Mother-of-Pearl Inlay Door Panels*](https://thesiamsociety.org/wp-content/uploads/2016/04/JSS_104_0g_Weeraya_RecreationOfMotherOfPearlInlayDoorPanels.pdf) |
| Kanok, ลายกระหนก | The change in width along a taper informs the two nose panels and the swept side cheeks. Short sections approximate the curve at the scale of the body diagram. [Thailand Foundation, *Thai Art*](https://thailandfoundation.or.th/th/thai-art/) |
| Thai weaving | Two crossing sets of lamellae on separate levels form an open rear service grille. The design draws on warp and weft construction. [Thailand Foundation, *The Making of Thai Silk*](https://thailandfoundation.or.th/the-making-of-thai-silk/) |
| Lacquer and gilding | Broad black surfaces carry the light. Gold is reserved on the rover for the optical index and one module register. PBR roughness distinguishes the shell, optical glass and polymer. [Royal Thai Embassy, *Artistic Thai Lacquerware*](https://tehran.thaiembassy.org/en/content/artistic-thai-lacquerware-invokes-baroque-style?cate=5d84630615e39c3cbc002bcf) |
| Domestic architecture | The overhang of a traditional house becomes the cross-section of three ceiling baffles, visible when looking above the optics. [Thailand Foundation, *Ruean Thai*](https://thailandfoundation.or.th/ruean-thai-understanding-traditional-thai-houses/) |

[Original vector reference board](../UI/assets/veil/reference-board.svg) · [Lens detail](screenshots/stage-2.2/lens-register.jpg) · [Rear vent and wheel covers](screenshots/stage-2.2/rover-aft.jpg)

## Files and integration

| Location | Contents |
| --- | --- |
| `UI/assets/veil/embodiment.blend` | Original Stage 2.1 source. The rover is an indicative topology model. |
| `UI/assets/veil/thai-embodiment.blend` | Editable Stage 2.2 chamber, body and tilt carriage in separate collections. A fourth, disabled collection holds the eight-land collet, split cheek and directional-louver alternatives. Isolate it to compare variants. |
| `UI/assets/veil/build_assets.py`, `export_assets.py` | Procedural Blender source and saved-scene exporter. Bevels remain editable in the source. The exporter batches the production meshes. |
| `UI/public/veil/optical-chamber.glb` | Seated chamber with layered ceiling frames, isolation gasket, fasteners and service rails. 6,856 triangles across four material primitives, 566,400 bytes. |
| `UI/public/veil/rover-topology.glb` | Camera assembly, retaining lands, convex optical element, shield returns, body panels, crossed vent, bearing caps and wheel inserts. 16,568 triangles across 12 material primitives, 999,712 bytes. |
| `UI/assets/veil/build_identity.py`, `UI/src/brand/opticalPaths.ts` | Regenerate shared vector paths for the register, tapered V and manually constructed VEIL lettering. |
| `UI/public/veil/identity/veil-light.svg`, `veil-dark.svg`, `veil-mono.svg` | Transparent light-ink, dark-ink and single-ink lockups. Light ink is used on the discovery masthead. |
| `UI/src/main.ts`, `UI/src/brand/logo.ts`, `UI/src/cockpit/palette.ts` | Discovery identity, DOM mark and canvas seals shared by the room instruments. |
| `UI/src/cockpit/embodimentScene.ts` | Offline optical field, radial acquisition, XR optical rail, body-state index and repositioned rover display. The register expands, aligns and fades over 280 ms. Reduced-motion mode suppresses it. The video uses its existing aspect fit. |
| `UI/assets/veil/build_audio.py`, `UI/public/veil/register-cues.wav`, `UI/src/cockpit/embodimentAudio.ts` | Seven original mono cues share a 24 kHz PCM bank. Entry includes a synthesized /v-ei-l/ formant gesture. Exit, acquisition, loss, warning, critical and command feedback use damped resonances and relay transients. Enabling sound loads the bank. The existing oscillator path covers loading and decode failure. |
| `UI/assets/veil/render_studies.py` | Renders the exported rover front, aft and lens detail in Blender Cycles. |
| `UI/tests/e2e/smoke.mjs`, `_docs/screenshots/stage-2.2/` | Browser regression checks and captures. Desktop images cover DRIVE, front, oblique, port, starboard, aft, ceiling, floor, decoded test video and signal loss. Mobile images cover DRIVE, front and oblique. |

Both GLBs have UV coordinates on every primitive and embed their texture data. The body and tilt carriage are separate export nodes. The tilt origin is at runtime coordinates (0, 0.228, −0.096) m. A Blender comparison against Stage 2.1 confirmed matching whole-rover bounds and matching position and orientation for the chassis, M5StickC module, Pi carrier, servo, hinge, camera housing and CSI board. These meshes serve the visual scene. Existing interaction targets handle ray and direct input.

## Rebuild

Run from the repository root. Use Blender 5.3. On macOS, the executable can be found inside the Blender app bundle.

```sh
# After hand-editing the Blender source, export it directly.
blender -b UI/assets/veil/thai-embodiment.blend --python-exit-code 1 --python UI/assets/veil/export_assets.py
# To recreate the Stage 2.2 source and exports from the procedural specification:
blender -b --python-exit-code 1 --python UI/assets/veil/build_assets.py
python3 UI/assets/veil/build_identity.py
python3 UI/assets/veil/build_audio.py
blender -b --python-exit-code 1 --python UI/assets/veil/render_studies.py
npm --prefix UI run build
npm --prefix UI test
```

The procedural rebuild writes a new copy of `thai-embodiment.blend` at the same path. Use the saved-scene exporter to preserve manual edits. Production asset paths stay stable across rebuilds.

## Verification and limits

The production build passed and 156 tests passed across 21 files, including XR ray and direct press, tracked hold/release, tracking loss, deadman expiry, ownership and E-STOP. Chromium checks use a loopback mock and a browser-generated WebRTC feed. The tests exercise DRIVE movement and stop, passive VEIL look, mode return, GLB loading, cue download, native audio-buffer playback and decoded 4:3 video followed by camera loss.

The reference board and studio renders were authored locally after ImageGen returned a usage-limit error. ElevenLabs access was unavailable, so the shipped cue bank is synthesized locally. The model inherits representative dimensions from Stage 2.1. Physical camera alignment, robot motion, binocular comfort, PICO 4 frame timing, controller haptics and headset audio still require hardware acceptance. The captures show desktop and phone-sized Chromium viewports.

## Ornament layer (Blender + CSS)

- **Companion (`UI/assets/veil/build_companion.py`)**
  - Kanok crest flames (ลายกนกเปลว) on the head, with a maroon plinth.
  - Prajam Yam seals on the back of the head and the chest.
  - Gold kanok tendrils on the cheeks.
  - Lacquer bands with gold hems on the shins.
  - Amber pixel face.
- **Drive cockpit (`UI/assets/veil/build_drive_cockpit.py`)**
  - A gilded Prajam Yam frieze on all 12 bays.
  - Kanok flames with lotus capitals on every column.
  - Prajam Yam floor inlays around the seat ring.
  - Ornaments have no bevel modifier, to keep the GLB around 5 MB.
- **CSS (`src/brand/patterns.ts`)**
  - `kanokband` scroll and `prajamrow` divider, exposed as `--pat-*-gilt`.
  - Used only in decorative pseudo-elements (masthead, discovery heading, drive header/footer, help header), never behind text or controls.
- **Rebuilding:** run `Blender -b --python-exit-code 1 --python <script>` from the repo root.
