/**
 * Unified Spatial Interaction for PICO 4 WebXR Controllers and PC Desktop Mouse.
 *
 * - Offline-safe local 3D controller models + Champagne Gold raycast lasers + hit reticles
 * - Trigger: select / hold 3D cockpit controls
 * - Grip: dead-man clutch for thumbstick locomotion (with haptic pulse)
 * - Face buttons: X = Mode DRIVE/VEIL, Y = E-STOP, A = Light, B = Recenter
 * - Desktop: hover raycast + click/hold on 3D cockpit panels & physical desk buttons
 */
import * as THREE from "three";
import { buttonPressed, readThumbstick, stickToDrive, sticksToMecanum } from "../services/locomotion";
import type { CockpitActionId, InteractiveTarget } from "./cockpitRoom";
import { VEIL_HEX } from "./palette";

export type InteractionMethod = "ray" | "direct" | "desktop";

export interface HandInputSnapshot {
  present: boolean;
  trigger: boolean;
  grip: boolean;
  stickX: number;
  stickY: number;
  btnPrimary: boolean;   // X (left) / A (right)
  btnSecondary: boolean; // Y (left) / B (right)
}

export interface XRControllerDiag {
  connectedHands: string[];
  gripHeld: boolean;
  stickX: number;
  stickY: number;
  stickSource: string;
  directHoveredId: CockpitActionId | null;
  directPressedId: CockpitActionId | null;
  lastMethod: InteractionMethod | null;
  left: HandInputSnapshot;
  right: HandInputSnapshot;
}

export interface SpatialInputCallbacks {
  onAction(id: CockpitActionId, method?: InteractionMethod): void;
  onHoldStart(id: CockpitActionId, method?: InteractionMethod): void;
  onHoldEnd(id: CockpitActionId): void;
  onXRDrive(drive: { linear: number; angular: number; strafe?: number } | null): void;
  onXRCamera?(tiltDeltaDeg: number, yawDeltaDeg?: number): void;
  onToggleMode(): void;
  onEmergencyStop(): void;
  onToggleLight(): void;
  onRecenter(): void;
  tactileAudio?(): boolean;
}

function isVisible(mesh: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = mesh; node; node = node.parent) {
    if (!node.visible) return false;
  }
  return true;
}

export interface DirectTouchResult {
  hovered: boolean;
  pressed: boolean;
}

/**
 * Evaluate proximity hover and physical button press in a target's local bounding box.
 * Uses hysteresis on release to avoid bounce at the button surface.
 */
export function evaluateDirectTouch(
  localPoint: THREE.Vector3,
  box: THREE.Box3,
  wasPressed: boolean,
  hoverMargin = 0.055,
  pressMargin = 0.014,
  releaseHysteresis = 0.012,
): DirectTouchResult {
  const dx = Math.max(box.min.x - localPoint.x, 0, localPoint.x - box.max.x);
  const dy = Math.max(box.min.y - localPoint.y, 0, localPoint.y - box.max.y);
  const dz = Math.max(box.min.z - localPoint.z, 0, localPoint.z - box.max.z);
  const dist = Math.hypot(dx, dy, dz);
  const pressThreshold = wasPressed ? pressMargin + releaseHysteresis : pressMargin;
  const pressed = dist <= pressThreshold;
  const hovered = pressed || dist <= hoverMargin;
  return { hovered, pressed };
}

interface ControllerVisuals {
  group: THREE.Group;
  ringMat: THREE.MeshStandardMaterial;
  trigMat: THREE.MeshStandardMaterial;
  gripMat: THREE.MeshStandardMaterial;
  tipMat: THREE.MeshBasicMaterial;
  stickDot: THREE.Mesh;
  tipAnchor: THREE.Object3D;
}

interface ControllerRig {
  source: XRInputSource | null;
  raySpace: THREE.XRTargetRaySpace;
  gripSpace: THREE.XRGripSpace;
  laser: THREE.Line;
  reticle: THREE.Mesh;
  visuals: ControllerVisuals;
  hoveredId: CockpitActionId | null;
  heldId: CockpitActionId | null;
  directHoveredId: CockpitActionId | null;
  directPressedId: CockpitActionId | null;
  triggerDown: boolean;
  triggerReleaseRequired: boolean;
}

function buildLocalControllerModel(): ControllerVisuals {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: VEIL_HEX.obsidianBlack,
    roughness: 0.4,
    metalness: 0.5,
  });
  const ringMat = new THREE.MeshStandardMaterial({
    color: VEIL_HEX.imperialGold,
    roughness: 0.24,
    metalness: 0.85,
    emissive: 0x2b1d08,
    emissiveIntensity: 0.4,
  });
  const trigMat = new THREE.MeshStandardMaterial({
    color: VEIL_HEX.imperialGold,
    roughness: 0.3,
    metalness: 0.7,
    emissive: 0x000000,
  });
  const gripMat = new THREE.MeshStandardMaterial({
    color: VEIL_HEX.darkWine,
    roughness: 0.4,
    metalness: 0.4,
    emissive: 0x000000,
  });

  // Handle grip
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.02, 0.115, 14), bodyMat);
  handle.rotation.x = Math.PI * 0.16;
  handle.position.set(0, -0.025, 0.03);
  g.add(handle);

  // Side Grip Squeeze Bar (lights up green when Dead-man Grip is held)
  const gripBar = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.042, 0.014), gripMat);
  gripBar.position.set(0, -0.022, 0.024);
  gripBar.rotation.x = Math.PI * 0.16;
  g.add(gripBar);

  // Tracking ring halo (PICO 4 style angled ring)
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.006, 8, 28), ringMat);
  ring.rotation.x = Math.PI * 0.38;
  ring.position.set(0, 0.02, -0.02);
  g.add(ring);

  // Trigger accent
  const trig = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.022, 0.018), trigMat);
  trig.position.set(0, -0.008, -0.015);
  g.add(trig);

  // Thumbstick cap (moves on top plate)
  const stickDot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.009, 0.008, 12),
    new THREE.MeshBasicMaterial({ color: VEIL_HEX.warmIvory }),
  );
  stickDot.position.set(0, 0.016, 0.004);
  g.add(stickDot);

  // Direct-interaction fingertip/index proximity orb at front of controller
  const tipMat = new THREE.MeshBasicMaterial({
    color: VEIL_HEX.champagneGold,
    transparent: true,
    opacity: 0.72,
  });
  const tipAnchor = new THREE.Mesh(new THREE.SphereGeometry(0.01, 12, 12), tipMat);
  tipAnchor.position.set(0, 0.006, -0.062);
  g.add(tipAnchor);

  return { group: g, ringMat, trigMat, gripMat, tipMat, stickDot, tipAnchor };
}

let sharedAudioCtx: AudioContext | null = null;
function playTactileTone(freqHz: number, durationSec = 0.045): void {
  try {
    const Ctor = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
    if (!Ctor) return;
    sharedAudioCtx ??= new Ctor();
    if (sharedAudioCtx.state === "suspended") void sharedAudioCtx.resume().catch(() => {});
    const now = sharedAudioCtx.currentTime;
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freqHz, now);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);
    osc.start(now);
    osc.stop(now + durationSec);
  } catch { /* audio feedback optional */ }
}

export function pulseHaptic(gp: Gamepad | null | undefined, value = 0.4, durationMs = 35): void {
  if (!gp) return;
  try {
    const ext = gp as Gamepad & {
      hapticActuators?: Array<{ pulse?: (v: number, d: number) => Promise<boolean> }>;
      vibrationActuator?: { playEffect?: (type: string, opts: { duration: number; strongMagnitude: number }) => Promise<string> };
    };
    if (typeof ext.hapticActuators?.[0]?.pulse === "function") {
      void ext.hapticActuators[0].pulse(value, durationMs)?.catch?.(() => {});
    } else if (typeof ext.vibrationActuator?.playEffect === "function") {
      void ext.vibrationActuator.playEffect("dual-rumble", { duration: durationMs, strongMagnitude: value })?.catch?.(() => {});
    }
  } catch { /* haptics optional */ }
}

const emptyHand = (): HandInputSnapshot => ({
  present: false,
  trigger: false,
  grip: false,
  stickX: 0,
  stickY: 0,
  btnPrimary: false,
  btnSecondary: false,
});

export class SpatialInteraction {
  private raycaster = new THREE.Raycaster();
  private tempMatrix = new THREE.Matrix4();
  private tempTipWorld = new THREE.Vector3();
  private tempTipLocal = new THREE.Vector3();
  private controllers: ControllerRig[] = [];
  private prevButtons = new Map<string, boolean>();
  private prevGripAny = false;
  private gripReleaseRequired = true;
  private lastCamStepAt = 0;
  private desktopHovered: CockpitActionId | null = null;
  private desktopHeld: CockpitActionId | null = null;
  private lastMethod: InteractionMethod | null = null;
  private lastDiag: XRControllerDiag = {
    connectedHands: [],
    gripHeld: false,
    stickX: 0,
    stickY: 0,
    stickSource: "none",
    directHoveredId: null,
    directPressedId: null,
    lastMethod: null,
    left: emptyHand(),
    right: emptyHand(),
  };

  constructor(
    private scene: THREE.Scene,
    private renderer: THREE.WebGLRenderer,
    private targets: InteractiveTarget[],
    private cb: SpatialInputCallbacks,
  ) {
    this.raycaster.far = 10;
    this.setupXRControllers();
  }

  private setupXRControllers(): void {
    const laserGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -3.5),
    ]);
    const reticleGeo = new THREE.RingGeometry(0.008, 0.016, 20);

    for (let index = 0; index < 2; index++) {
      const raySpace = this.renderer.xr.getController(index);
      const gripSpace = this.renderer.xr.getControllerGrip(index);

      const laserMat = new THREE.LineBasicMaterial({
        color: VEIL_HEX.champagneGold,
        transparent: true,
        opacity: 0.75,
      });
      const laser = new THREE.Line(laserGeo, laserMat);
      laser.visible = false;
      raySpace.add(laser);

      const reticle = new THREE.Mesh(
        reticleGeo,
        new THREE.MeshBasicMaterial({ color: 0xf0cb88, side: THREE.DoubleSide, depthTest: false }),
      );
      reticle.renderOrder = 12;
      reticle.visible = false;
      this.scene.add(reticle);

      const visuals = buildLocalControllerModel();
      visuals.group.visible = false;
      gripSpace.add(visuals.group);

      this.scene.add(raySpace, gripSpace);

      const rig: ControllerRig = {
        source: null,
        raySpace,
        gripSpace,
        laser,
        reticle,
        visuals,
        hoveredId: null,
        heldId: null,
        directHoveredId: null,
        directPressedId: null,
        triggerDown: false,
        triggerReleaseRequired: true,
      };
      raySpace.addEventListener("connected", ({ data }) => {
        rig.source = data;
        rig.laser.visible = true;
        rig.visuals.group.visible = true;
      });
      raySpace.addEventListener("disconnected", () => {
        if (rig.source) {
          for (const button of [0, 4, 5]) this.prevButtons.delete(`${rig.source.handedness}:${button}`);
        }
        rig.source = null;
        rig.triggerReleaseRequired = true;
        this.requireGripRelease();
        rig.laser.visible = false;
        rig.reticle.visible = false;
        rig.visuals.group.visible = false;
        rig.hoveredId = null;
        rig.directHoveredId = null;
        if (rig.directPressedId) {
          const t = this.targets.find((cand) => cand.id === rig.directPressedId);
          if (t?.holdable) this.cb.onHoldEnd(rig.directPressedId);
          rig.directPressedId = null;
        }
        if (rig.heldId) {
          this.cb.onHoldEnd(rig.heldId);
          rig.heldId = null;
        }
      });
      this.controllers.push(rig);
    }
  }

  get activeHoverId(): CockpitActionId | null {
    return (
      this.controllers.find((c) => c.directHoveredId)?.directHoveredId ??
      this.controllers.find((c) => c.hoveredId)?.hoveredId ??
      this.desktopHovered
    );
  }

  get diag(): XRControllerDiag {
    return this.lastDiag;
  }

  private visibleTargetMeshes(): THREE.Mesh[] {
    return this.targets.filter((t) => isVisible(t.mesh)).map((t) => t.mesh);
  }

  /** Update desktop hover from NDC coordinates (-1..1). */
  updateDesktopPointer(ndcX: number, ndcY: number, camera: THREE.Camera): CockpitActionId | null {
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
    const hits = this.raycaster.intersectObjects(this.visibleTargetMeshes(), false);
    this.desktopHovered = (hits[0]?.object.userData.cockpitAction as CockpitActionId | undefined) ?? null;
    this.refreshTargetVisuals();
    return this.desktopHovered;
  }

  /** Desktop pointer down at NDC (-1..1); returns true if a 3D control was hit. */
  desktopDown(ndcX: number, ndcY: number, camera: THREE.Camera): boolean {
    const id = this.updateDesktopPointer(ndcX, ndcY, camera);
    if (!id) return false;
    this.lastMethod = "desktop";
    const target = this.targets.find((t) => t.id === id);
    if (target?.holdable) {
      this.desktopHeld = id;
      this.cb.onHoldStart(id, "desktop");
    } else {
      this.cb.onAction(id, "desktop");
    }
    this.refreshTargetVisuals();
    return true;
  }

  desktopUp(): void {
    if (this.desktopHeld) {
      const id = this.desktopHeld;
      this.desktopHeld = null;
      this.cb.onHoldEnd(id);
      this.refreshTargetVisuals();
    }
  }

  /** Process WebXR controllers (raycasts, direct proximity touch, trigger clicks, grip dead-man, thumbsticks, face buttons). */
  updateXR(session: XRSession): void {
    const meshes = this.visibleTargetMeshes();
    const directTargets = this.targets.filter((t) => t.directInteractive && isVisible(t.mesh));

    for (const rig of this.controllers) {
      if (!rig.laser.visible) continue;
      rig.raySpace.updateMatrixWorld(true);
      rig.gripSpace.updateMatrixWorld(true);

      // Mode B: Direct Interaction (controller fingertip proximity + physical press)
      rig.visuals.tipAnchor.getWorldPosition(this.tempTipWorld);
      let nextDirectHover: CockpitActionId | null = null;
      let nextDirectPress: CockpitActionId | null = null;
      for (const t of directTargets) {
        if (!t.mesh.geometry.boundingBox) t.mesh.geometry.computeBoundingBox();
        const box = t.mesh.geometry.boundingBox;
        if (!box) continue;
        this.tempTipLocal.copy(this.tempTipWorld);
        t.mesh.worldToLocal(this.tempTipLocal);
        const res = evaluateDirectTouch(
          this.tempTipLocal,
          box,
          rig.directPressedId === t.id,
          0.055,
          t.touchPadding ?? 0.014,
        );
        if (res.pressed) {
          nextDirectHover = t.id;
          nextDirectPress = t.id;
          break;
        }
        if (res.hovered && !nextDirectHover) {
          nextDirectHover = t.id;
        }
      }

      if (nextDirectHover && nextDirectHover !== rig.directHoveredId) {
        pulseHaptic(rig.source?.gamepad, 0.16, 14);
      }
      if (nextDirectPress && nextDirectPress !== rig.directPressedId) {
        this.lastMethod = "direct";
        const target = this.targets.find((t) => t.id === nextDirectPress);
        pulseHaptic(rig.source?.gamepad, 0.55, 36);
        if (this.cb.tactileAudio?.() !== false) playTactileTone(660);
        if (target?.holdable) {
          this.cb.onHoldStart(nextDirectPress, "direct");
        } else {
          this.cb.onAction(nextDirectPress, "direct");
        }
      } else if (rig.directPressedId && rig.directPressedId !== nextDirectPress) {
        const prevTarget = this.targets.find((t) => t.id === rig.directPressedId);
        if (prevTarget?.holdable) this.cb.onHoldEnd(rig.directPressedId);
      }
      rig.directHoveredId = nextDirectHover;
      rig.directPressedId = nextDirectPress;

      rig.visuals.tipMat.color.setHex(
        nextDirectPress ? 0x7ed39b : nextDirectHover ? 0xf0cb88 : VEIL_HEX.champagneGold,
      );
      rig.visuals.tipMat.opacity = nextDirectPress ? 1.0 : nextDirectHover ? 0.95 : 0.72;

      // Mode A: Ray Interaction (laser + reticle)
      this.tempMatrix.identity().extractRotation(rig.raySpace.matrixWorld);
      this.raycaster.ray.origin.setFromMatrixPosition(rig.raySpace.matrixWorld);
      this.raycaster.ray.direction.set(0, 0, -1).applyMatrix4(this.tempMatrix);

      const hits = this.raycaster.intersectObjects(meshes, false);
      const hit = hits[0];
      const nextId = (hit?.object.userData.cockpitAction as CockpitActionId | undefined) ?? null;
      rig.hoveredId = nextId;

      if (hit && !rig.directPressedId) {
        const dist = Math.max(0.15, hit.distance);
        rig.laser.scale.z = dist / 3.5;
        rig.reticle.visible = true;
        rig.reticle.position.copy(hit.point).addScaledVector(this.raycaster.ray.direction, -0.015);
        rig.reticle.lookAt(this.raycaster.ray.origin);
      } else {
        rig.laser.scale.z = 1;
        rig.reticle.visible = false;
      }
    }

    const sources = [...session.inputSources];
    const hands: string[] = [];
    let gripAny = false;
    type Stick = { x: number; y: number };
    let leftStick = null as Stick | null;
    let rightStick = null as Stick | null;
    let stickX = 0, stickY = 0, stickSource = "none";
    const leftSnap = emptyHand();
    const rightSnap = emptyHand();

    sources.forEach((src) => {
      if (src.handedness !== "none") hands.push(src.handedness);
      const gp = src.gamepad;
      if (!gp) return;

      const edge = (btnIdx: number) => {
        const key = `${src.handedness}:${btnIdx}`;
        const now = buttonPressed(gp, btnIdx);
        const was = this.prevButtons.get(key) ?? false;
        this.prevButtons.set(key, now);
        return { now, pressed: now && !was, released: !now && was };
      };

      // Trigger (buttons[0]) interacts with hovered 3D panel/button
      const trig = edge(0);
      const rig = this.controllers.find((candidate) => candidate.source === src);
      if (rig) {
        rig.triggerDown = trig.now;
        if (!trig.now) rig.triggerReleaseRequired = false;
        if (trig.pressed && !rig.triggerReleaseRequired && rig.hoveredId && rig.directPressedId !== rig.hoveredId) {
          this.lastMethod = "ray";
          const target = this.targets.find((t) => t.id === rig.hoveredId);
          pulseHaptic(gp, 0.45, 30);
          if (this.cb.tactileAudio?.() !== false) playTactileTone(520);
          if (target?.holdable) {
            rig.heldId = rig.hoveredId;
            this.cb.onHoldStart(rig.hoveredId, "ray");
          } else {
            this.cb.onAction(rig.hoveredId, "ray");
          }
        }
        if (trig.released && rig.heldId) {
          const held = rig.heldId;
          rig.heldId = null;
          this.cb.onHoldEnd(held);
        }
      }

      // Grip (buttons[1]) acts as dead-man switch for thumbstick locomotion
      const grip = buttonPressed(gp, 1);
      if (grip) gripAny = true;

      const stick = readThumbstick(gp);
      const btn4 = edge(4);
      const btn5 = edge(5);

      // Update live 3D controller indicator lights
      if (rig) {
        rig.visuals.trigMat.emissive.setHex(trig.now ? 0xf0cb88 : 0x000000);
        rig.visuals.trigMat.emissiveIntensity = trig.now ? 1.4 : 0;
        rig.visuals.gripMat.emissive.setHex(grip ? 0x4ca86d : 0x000000);
        rig.visuals.gripMat.emissiveIntensity = grip ? 1.3 : 0;
        rig.visuals.ringMat.emissive.setHex(grip ? 0x4ca86d : 0x2b1d08);
        rig.visuals.ringMat.emissiveIntensity = grip ? 0.9 : 0.4;
        rig.visuals.stickDot.position.set(stick.x * 0.008, 0.016, 0.004 + stick.y * 0.008);
      }

      if (src.handedness === "left") {
        Object.assign(leftSnap, {
          present: true, trigger: trig.now, grip, stickX: stick.x, stickY: stick.y,
          btnPrimary: btn4.now, btnSecondary: btn5.now,
        });
      } else if (src.handedness === "right") {
        Object.assign(rightSnap, {
          present: true, trigger: trig.now, grip, stickX: stick.x, stickY: stick.y,
          btnPrimary: btn4.now, btnSecondary: btn5.now,
        });
      }

      // RoverC mecanum layout: left stick = move + slide, right stick X = rotate.
      if (src.handedness === "left" || sources.length === 1) {
        stickX = stick.x;
        stickY = stick.y;
        stickSource = stick.source;
        leftStick = { x: stick.x, y: stick.y };
      } else if (src.handedness === "right") {
        rightStick = { x: stick.x, y: stick.y };
      }
      if (src.handedness === "right" && sources.length > 1 && !gripAnyHeld(sources) && Math.abs(stick.y) > 0.25) {
        const now = performance.now();
        if (now - this.lastCamStepAt >= 90) {
          this.lastCamStepAt = now;
          this.cb.onXRCamera?.(stick.y * 6, stick.x * 6);
        }
      }

      // Face buttons (xr-standard: 4 = A/X, 5 = B/Y)
      if (src.handedness === "left") {
        if (btn4.pressed) { pulseHaptic(gp, 0.5, 45); this.cb.onToggleMode(); }
        if (btn5.pressed) { pulseHaptic(gp, 0.9, 120); this.cb.onEmergencyStop(); }
      } else if (src.handedness === "right") {
        if (btn4.pressed) { pulseHaptic(gp, 0.35, 30); this.cb.onToggleLight(); }
        if (btn5.pressed) { pulseHaptic(gp, 0.4, 35); this.cb.onRecenter(); }
      }
    });

    if (gripAny && !this.prevGripAny) {
      const gp = sources.find((s) => s.gamepad && buttonPressed(s.gamepad, 1))?.gamepad;
      pulseHaptic(gp, 0.35, 35);
    }
    this.prevGripAny = gripAny;

    this.lastDiag = {
      connectedHands: hands,
      gripHeld: gripAny,
      stickX,
      stickY,
      stickSource,
      directHoveredId: this.controllers.find((c) => c.directHoveredId)?.directHoveredId ?? null,
      directPressedId: this.controllers.find((c) => c.directPressedId)?.directPressedId ?? null,
      lastMethod: this.lastMethod,
      left: leftSnap,
      right: rightSnap,
    };
    if (!gripAny) this.gripReleaseRequired = false;
    const drive: { linear: number; angular: number; strafe?: number } = !leftStick
      ? { linear: 0, angular: rightStick ? stickToDrive(rightStick.x, 0).angular : 0 }
      : rightStick
        ? sticksToMecanum(leftStick, rightStick)
        : stickToDrive(leftStick.x, leftStick.y); // single controller: X turns
    this.cb.onXRDrive(gripAny && !this.gripReleaseRequired ? drive : null);
    this.refreshTargetVisuals();
  }

  requireGripRelease(): void {
    this.gripReleaseRequired = true;
  }

  clearXRHolds(): void {
    this.requireGripRelease();
    this.prevGripAny = false;
    this.prevButtons.clear();
    for (const rig of this.controllers) {
      rig.hoveredId = null;
      rig.directHoveredId = null;
      if (rig.directPressedId) {
        const target = this.targets.find((t) => t.id === rig.directPressedId);
        if (target?.holdable) this.cb.onHoldEnd(rig.directPressedId);
        rig.directPressedId = null;
      }
      rig.triggerDown = false;
      rig.triggerReleaseRequired = true;
      rig.reticle.visible = false;
      if (rig.heldId) {
        this.cb.onHoldEnd(rig.heldId);
        rig.heldId = null;
      }
    }
    this.refreshTargetVisuals();
  }

  private refreshTargetVisuals(): void {
    for (const t of this.targets) {
      if (!t.onVisualState) continue;
      const hovered =
        this.desktopHovered === t.id ||
        this.controllers.some((c) => c.laser.visible && (c.hoveredId === t.id || c.directHoveredId === t.id));
      const pressed =
        this.desktopHeld === t.id ||
        this.controllers.some(
          (c) => c.heldId === t.id || c.directPressedId === t.id || (c.triggerDown && c.hoveredId === t.id),
        );
      t.onVisualState(hovered, pressed);
    }
  }

  dispose(): void {
    for (const rig of this.controllers) {
      this.scene.remove(rig.raySpace, rig.gripSpace, rig.reticle);
      rig.visuals.group.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const m of mats) m.dispose();
      });
      rig.laser.geometry.dispose();
      (rig.laser.material as THREE.Material).dispose();
      rig.reticle.geometry.dispose();
      (rig.reticle.material as THREE.Material).dispose();
    }
    this.controllers = [];
  }
}

/** Either grip is the dead-man; while held, the right stick turns instead of tilting. */
function gripAnyHeld(sources: readonly XRInputSource[]): boolean {
  return sources.some((s) => !!s.gamepad && buttonPressed(s.gamepad, 1));
}
