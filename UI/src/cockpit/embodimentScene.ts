import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { AppState } from "../app/store";
import { registerPath } from "../brand/opticalPaths";
import { disposeTree } from "../three/renderer";
import type { VeilMaterialLibrary } from "../three/veilMaterials";
import type { InteractiveTarget } from "./cockpitRoom";
import { EmbodimentAudio } from "./embodimentAudio";
import { perceptionState, resolveEmbodimentReadout, type EmbodimentReadout, type SubsystemAvailability } from "./embodimentStates";
import {
  VEIL_FONT,
  VEIL_HEX,
  VEIL_MONO,
  VEIL_PALETTE as P,
  drawCornerBrackets,
  drawOrnamentalDivider,
  drawSubtleThaiEngraving,
  drawVeilPanelFrame,
  roundRect,
} from "./palette";
import type { CockpitSnapshot } from "./safetyController";

export { perceptionState };

const ROOT = `${import.meta.env.BASE_URL}veil/`;
const OPTICAL_WIDTH = 2.64;
const OPTICAL_HEIGHT = (OPTICAL_WIDTH * 9) / 16;

function display(width: number, height: number, w: number, h: number, transparent = false) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, transparent });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  return { ctx, texture, mesh };
}

function text(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  size: number,
  color: string,
  font = VEIL_MONO,
  weight = 600,
): void {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.fillText(value, x, y);
}

function toneColor(tone: "ok" | "warn" | "err" | "dim" | SubsystemAvailability): string {
  switch (tone) {
    case "ok":
    case "active":
      return P.statusOk;
    case "available":
      return P.champagneGoldBright;
    case "warn":
    case "initializing":
    case "simulated":
      return P.statusWarn;
    case "err":
      return P.statusErr;
    default:
      return P.mutedIvory;
  }
}

export class EmbodimentScene {
  readonly group = new THREE.Group();
  private shutter = display(1280, 720, OPTICAL_WIDTH, OPTICAL_HEIGHT);
  private film = new THREE.Mesh(
    new THREE.PlaneGeometry(OPTICAL_WIDTH, OPTICAL_HEIGHT),
    new THREE.MeshBasicMaterial({ toneMapped: false }),
  );
  private bezelHud = display(1280, 720, OPTICAL_WIDTH, OPTICAL_HEIGHT, true);
  private rail = display(1120, 112, 2.02, 0.202, true);
  private status = display(960, 322, 0.94, 0.315, true);
  private body = new THREE.Group();
  private audio = new EmbodimentAudio();
  private lastVisual = "";
  private lastAlarm = "";
  private motionAck: number | null = null;
  private awaitingAck = false;
  private wasMoving = false;
  private videoReady = false;
  private active = false;
  private acquired = 0;
  private fade = 0;
  private transition = new THREE.Mesh(
    new THREE.PlaneGeometry(OPTICAL_WIDTH, OPTICAL_HEIGHT),
    new THREE.MeshBasicMaterial({ color: 0x100d0e, transparent: true, depthWrite: false, toneMapped: false }),
  );
  private register = display(128, 128, 0.16, 0.16, true);
  private tiltPivot: THREE.Object3D | null = null;
  private lastTiltRad = Number.NaN;
  private lastPanRad = Number.NaN;
  /**
   * The optical viewport. In XR it is head-locked: it rides with the headset,
   * so the room never swings past your eyes. What changes when you turn is the
   * robot camera image itself, because the real pan/tilt head turns with you.
   */
  private optics = new THREE.Group();
  private tmpInv = new THREE.Matrix4();
  private tmpQuat = new THREE.Quaternion();
  private actLightMat: THREE.MeshStandardMaterial | null = null;
  private keyLight!: THREE.DirectionalLight;
  private assetsRequested = false;
  private ended = false;
  private assetError = false;
  private filmTexture: THREE.VideoTexture | null = null;
  private filmElement: HTMLVideoElement | null = null;
  private reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  private xrDock = new THREE.Group();
  private followButton: THREE.Mesh;
  private setFollowVisual!: (label: string, tone: "ready" | "active" | "disabled") => void;
  private retryButton: THREE.Mesh;
  private testButton: THREE.Mesh;
  private testPulse = 0;

  constructor(
    register: (target: InteractiveTarget) => void,
    private materials?: VeilMaterialLibrary,
    private shadowsEnabled = true,
    private onShadowDirty?: () => void,
  ) {
    this.group.name = "embodiment-chamber";
    this.group.visible = false;

    // 1. Primary Optical Viewport (16:9 at z = -1.815, y = +0.06)
    this.shutter.mesh.position.set(0, 0.06, -1.815);
    this.film.position.set(0, 0.06, -1.810);
    this.film.visible = false;
    this.bezelHud.mesh.position.set(0, 0.06, -1.806);
    this.bezelHud.mesh.renderOrder = 1;
    this.bezelHud.mesh.visible = false;

    this.transition.position.set(0, 0.06, -1.804);
    this.transition.renderOrder = 2;

    this.register.ctx.scale(128 / 60, 128 / 60);
    this.register.ctx.fillStyle = P.champagneGold;
    this.register.ctx.fill(new Path2D(registerPath));
    this.register.texture.needsUpdate = true;
    this.register.mesh.position.set(0, 0.06, -1.798);
    this.register.mesh.renderOrder = 3;

    // 2. Overhead VR Perception Rail (only shown in WebXR)
    this.rail.mesh.position.set(0, 0.74, -1.32);
    this.rail.mesh.rotation.x = 0.16;

    // 3. Prominent CN360 RoverC on Somatic Plinth Turntable (cleanly separated left at x=-0.60, flush y=-0.673)
    this.body.position.set(-0.60, -0.673, -1.12);
    this.body.rotation.y = Math.PI + 0.54;
    this.body.rotation.x = 0;
    this.body.scale.setScalar(1.0);

    if (this.materials) {
      const roverShadow = new THREE.Mesh(
        new THREE.PlaneGeometry(0.50, 0.56),
        this.materials.contactShadowMat(0.76),
      );
      roverShadow.rotation.x = -Math.PI / 2;
      roverShadow.position.set(-0.60, -0.725, -1.12);
      this.group.add(roverShadow);
    }

    // 4. Angled Somatic Body & Sensor Fascia cleanly atop the plinth right zone (zero overlap with RoverC)
    this.status.mesh.position.set(0.42, -0.578, -1.076);
    this.status.mesh.rotation.x = -0.36;

    // 5. Architectural Thai Futurism Chamber Illumination (key + soft directional bounce + uniform burgundy ambient)
    const hemi = new THREE.HemisphereLight(0xf3dfc4, 0x261016, 0.90);
    const ambientBurgundy = new THREE.AmbientLight(0x580f20, 0.34);
    const key = new THREE.DirectionalLight(0xffe7c6, 1.48);
    this.keyLight = key;
    key.position.set(-1.1, 1.9, 1.0);
    if (this.shadowsEnabled) {
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.bias = -0.0005;
      key.shadow.camera.near = 0.4;
      key.shadow.camera.far = 5.5;
      key.shadow.camera.left = -1.6;
      key.shadow.camera.right = 1.6;
      key.shadow.camera.top = 1.4;
      key.shadow.camera.bottom = -1.4;
    }
    const aftFill = new THREE.DirectionalLight(0xe5bd84, 0.85);
    aftFill.position.set(0.2, 0.95, 1.6);
    const roverKey = new THREE.PointLight(0xffe1b5, 1.15, 1.85, 1.8);
    roverKey.position.set(-0.54, -0.26, -0.78);
    const roverRim = new THREE.PointLight(0xe8d6ae, 0.85, 1.75, 1.8);
    roverRim.position.set(-0.86, -0.18, -1.44);

    this.group.add(
      hemi,
      ambientBurgundy,
      key,
      aftFill,
      roverKey,
      roverRim,
      this.xrDock,
      this.optics,
      this.rail.mesh,
      this.status.mesh,
      this.body,
    );

    this.optics.name = "veil-optics";
    this.optics.add(this.shutter.mesh, this.film, this.bezelHud.mesh, this.transition, this.register.mesh);

    // 6. Ergonomic Seated PICO 4 VR Spatial Dock (slab & buttons share identical plane orientation!)
    const dockPitch = -0.36; // PlaneGeometry upright facing operator (+Z) tilts back toward ceiling
    const dockSlab = new THREE.Mesh(
      new THREE.BoxGeometry(1.78, 0.128, 0.022),
      this.materials?.satinBlackMetal ?? new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.34, metalness: 0.55 }),
    );
    dockSlab.position.set(0.06, -0.535, -0.76);
    dockSlab.rotation.x = dockPitch;
    const dockTrim = new THREE.Mesh(
      new THREE.BoxGeometry(1.80, 0.136, 0.014),
      this.materials?.architecturalBronze ?? new THREE.MeshStandardMaterial({ color: VEIL_HEX.champagneGoldDim, roughness: 0.3, metalness: 0.82 }),
    );
    dockTrim.position.set(0.06, -0.538, -0.766);
    dockTrim.rotation.x = dockPitch;
    this.xrDock.add(dockTrim, dockSlab);

    this.followButton = this.createDockButton(register, "veil-follow", "PAUSE HEAD", -0.28, 0.38, false, (fn) => {
      this.setFollowVisual = fn;
    });
    this.createDockButton(register, "veil-drive", "DRIVE", -0.64, 0.24);
    this.createDockButton(register, "veil-recenter", "CENTER VIEW", 0.06, 0.24);
    this.createDockButton(register, "veil-controls", "VR GUIDE", 0.33, 0.24);
    this.createDockButton(register, "veil-stop", "E-STOP", 0.59, 0.22, true);
    this.createDockButton(register, "veil-zoom-out", "−", 0.76, 0.085);
    this.createDockButton(register, "veil-zoom-in", "+", 0.855, 0.085);

    this.retryButton = this.createDockButton(register, "veil-retry-video", "RETRY OPTICS", 0, 0.34);
    this.retryButton.position.set(0, -0.38, -1.78);
    this.retryButton.rotation.x = 0;

    this.testButton = this.createDockButton(register, "veil-test", "TEST INPUT", -0.34, 0.19);
    this.testButton.position.set(-0.34, -0.50, -0.48);
    this.testButton.rotation.x = -0.44;
    this.testButton.scale.y = 0.74;
  }

  private createDockButton(
    register: (target: InteractiveTarget) => void,
    id: InteractiveTarget["id"],
    label: string,
    x: number,
    width = 0.25,
    stop = false,
    exposeState?: (fn: (nextLabel: string, nextTone: "ready" | "active" | "disabled") => void) => void,
  ): THREE.Mesh {
    const surface = display(384, 128, width, 0.105);
    const { mesh, ctx, texture } = surface;
    let visualKey = "";
    let overrideLabel = label;
    let overrideTone: "ready" | "active" | "disabled" = "ready";
    let lastHovered = false;
    let lastPressed = false;

    const paint = (hovered: boolean, pressed: boolean) => {
      lastHovered = hovered;
      lastPressed = pressed;
      const key = `${hovered}|${pressed}|${overrideLabel}|${overrideTone}`;
      if (key === visualKey) return;
      visualKey = key;

      ctx.fillStyle = stop
        ? (hovered ? "#A51E32" : "#6E1322")
        : overrideTone === "active"
          ? "#183928"
          : overrideTone === "disabled"
            ? "#161113"
            : hovered ? "#4A1824" : "#1C0F13";
      ctx.fillRect(0, 0, 384, 128);

      ctx.fillStyle = pressed
        ? P.warmIvory
        : stop ? P.statusErr
          : overrideTone === "active" ? P.statusOk
            : overrideTone === "disabled" ? "#5A4D48"
              : P.imperialGold;
      ctx.fillRect(0, 0, 384, 8);
      ctx.strokeStyle = overrideTone === "active" ? P.statusOk : stop ? P.statusErr : "rgba(201, 164, 92, 0.45)";
      ctx.lineWidth = 3;
      ctx.strokeRect(2, 2, 380, 124);

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      text(ctx, overrideLabel, 192, 68, 28, overrideTone === "disabled" ? P.mutedIvory : P.warmIvory, VEIL_FONT, 700);
      texture.needsUpdate = true;
    };
    paint(false, false);
    exposeState?.((nextLabel, nextTone) => {
      if (overrideLabel === nextLabel && overrideTone === nextTone) return;
      overrideLabel = nextLabel;
      overrideTone = nextTone;
      paint(lastHovered, lastPressed);
    });
    // Position directly in front of dockSlab surface (z = -0.76, y = -0.535, rotation.x = -0.36)
    mesh.position.set(x, -0.530, -0.746);
    mesh.rotation.x = -0.36;
    register({
      id,
      mesh,
      holdable: false,
      directInteractive: id === "veil-test",
      onVisualState: (hovered, pressed) => paint(hovered, pressed),
    });
    this.xrDock.add(mesh);
    return mesh;
  }

  ensureModelsLoaded(): void {
    if (this.assetsRequested || this.ended) return;
    this.assetsRequested = true;
    void this.loadModels();
  }

  private async loadModels(): Promise<void> {
    const loader = new GLTFLoader();
    await Promise.all([
      this.addModel(loader, "optical-chamber", this.group),
      this.addModel(loader, "rover-topology", this.body),
    ]);
  }

  private async addModel(loader: GLTFLoader, name: string, parent: THREE.Group): Promise<void> {
    try {
      const { scene } = await loader.loadAsync(`${ROOT}${name}.glb`);
      if (this.ended) {
        disposeTree(scene);
        return;
      }
      parent.add(scene);
      this.materials?.applyMaterialUpgrade(scene, this.shadowsEnabled);
      if (parent === this.body) {
        this.tiltPivot = scene.getObjectByName("TiltArticulation") ?? null;
        const led = scene.getObjectByName("PiActLight") as THREE.Mesh | undefined;
        if (led && led.material instanceof THREE.MeshStandardMaterial) {
          this.actLightMat = led.material;
        }
      }
      this.onShadowDirty?.();
    } catch {
      this.assetError = true;
    }
  }

  attachVideo(texture: THREE.VideoTexture | null, element: HTMLVideoElement | null): void {
    this.filmTexture = texture;
    this.filmElement = element;
    this.film.material.map = texture;
    this.film.material.needsUpdate = true;
  }

  setShadowsEnabled(enabled: boolean): void {
    this.shadowsEnabled = enabled;
    if (this.keyLight) this.keyLight.castShadow = enabled;
    this.materials?.applyMaterialUpgrade(this.group, enabled);
    this.onShadowDirty?.();
  }

  confirmTest(): void {
    this.testPulse = 0.35;
    this.audio.play("command");
  }

  setVolume(volume: number): void {
    this.audio.setVolume(volume);
  }

  /**
   * Head-lock the optical viewport to the viewer (world pose, XR only).
   * Pass null to return it to its fixed place in front of the desktop camera.
   */
  anchorOptics(position: THREE.Vector3 | null, rotation: THREE.Quaternion | null): void {
    if (!position || !rotation) {
      this.optics.position.set(0, 0, 0);
      this.optics.quaternion.identity();
      return;
    }
    this.group.updateWorldMatrix(true, false);
    this.tmpInv.copy(this.group.matrixWorld).invert();
    this.optics.position.copy(position).applyMatrix4(this.tmpInv);
    this.group.getWorldQuaternion(this.tmpQuat).invert();
    this.optics.quaternion.copy(this.tmpQuat).multiply(rotation);
  }

  update(dt: number, active: boolean, snap: CockpitSnapshot, state: AppState): void {
    if (!active) {
      if (this.active) {
        this.audio.play(!snap.connected ? "lost" : snap.estopLatched ? "critical" : "leave");
      }
      this.active = false;
      this.wasMoving = false;
      this.group.visible = false;
      return;
    }
    if (!this.assetsRequested) {
      this.ensureModelsLoaded();
    }
    const wasActive = this.active;
    this.group.visible = true;
    this.active = true;

    const video = this.filmElement;
    const ready = !!(
      snap.connected &&
      state.video.state === "live" &&
      !state.video.blocked &&
      this.filmTexture &&
      video &&
      video.readyState >= 2 &&
      video.videoWidth &&
      video.videoHeight
    );

    if (!wasActive) this.audio.play(ready ? "acquired" : "enter");
    else if (ready !== this.videoReady) this.audio.play(ready ? "acquired" : "lost");

    if (!wasActive || (ready && !this.videoReady)) {
      this.acquired = 0.38;
      this.fade = 0.28;
    }
    this.fade = Math.max(0, this.fade - dt);
    this.transition.visible = this.fade > 0 && !this.reduceMotion.matches;
    this.transition.material.opacity = (this.fade / 0.28) ** 2;
    this.register.mesh.visible = this.transition.visible;
    if (this.transition.visible) {
      const phase = 1 - this.fade / 0.28;
      this.register.mesh.scale.setScalar(0.55 + 1.05 * phase);
      this.register.mesh.rotation.z = ((1 - phase) * Math.PI) / 8;
      this.register.mesh.material.opacity = 1 - phase * phase;
    }

    this.videoReady = ready;
    this.film.visible = ready;
    this.bezelHud.mesh.visible = ready;
    if (ready && video) {
      const aspect = video.videoWidth / video.videoHeight;
      this.film.scale.set(Math.min(1, (aspect * 9) / 16), Math.min(1, 16 / 9 / aspect), 1);
    }

    const problem = state.health.problems.find((p) => p.level === "err") ?? state.health.problems[0];
    const alarm = problem?.code ?? "";
    if (alarm && alarm !== this.lastAlarm) this.audio.play(problem?.level === "err" ? "critical" : "warning");
    this.lastAlarm = alarm;

    const moving = snap.headLinked || snap.driveArmed;
    if (moving && !this.wasMoving) {
      this.motionAck = snap.ackSeq;
      this.awaitingAck = true;
    } else if (!moving) {
      this.awaitingAck = false;
    }
    if (this.awaitingAck && snap.telemetryFresh && snap.ackSeq !== this.motionAck) {
      this.awaitingAck = false;
      this.audio.play("command");
    }
    this.wasMoving = moving;

    // Articulated RoverC camera head (commanded pan + tilt) & Pi ACT light reflection
    if (this.tiltPivot) {
      const showCommand = snap.robotSource === "mock" || state.health.hardware?.pantilt === true;
      const nextTilt = showCommand ? -THREE.MathUtils.degToRad(state.control.head.pitch) : 0;
      const nextPan = showCommand ? -THREE.MathUtils.degToRad(state.control.head.yaw) : 0;
      if (Math.abs(nextTilt - this.lastTiltRad) > 1e-4 || Math.abs(nextPan - this.lastPanRad) > 1e-4) {
        this.tiltPivot.rotation.order = "YXZ";
        this.tiltPivot.rotation.x = nextTilt;
        this.tiltPivot.rotation.y = nextPan;
        this.lastTiltRad = nextTilt;
        this.lastPanRad = nextPan;
        this.onShadowDirty?.();
      }
    }
    if (this.actLightMat) {
      const lit = snap.connected && snap.lightOn;
      this.actLightMat.color.setHex(lit ? 0xf5c87a : 0x262118);
      this.actLightMat.emissive.setHex(lit ? 0xe5a94e : 0x120f0a);
      this.actLightMat.emissiveIntensity = lit ? 2.1 : 0.1;
    }

    this.testPulse = Math.max(0, this.testPulse - dt);
    (this.testButton.material as THREE.MeshBasicMaterial).color.setHex(this.testPulse > 0 ? 0xb7e6bf : 0xffffff);

    const readout = resolveEmbodimentReadout(snap, state, ready);
    this.rail.mesh.visible = snap.xrPresenting;
    this.xrDock.visible = snap.xrPresenting;
    this.retryButton.visible = snap.xrPresenting && (readout.canRetryCamera || readout.canActivateAutoplay);

    const followCapable = snap.xrTrackingState === "tracking" && snap.xrVisibilityState === "visible" &&
      !snap.estopLatched &&
      (snap.robotSource === "mock" || (state.health.state === "ok" && state.health.hardware?.pantilt === true));
    this.followButton.visible = snap.xrPresenting;
    this.setFollowVisual?.(
      snap.headLinked ? "PAUSE HEAD" : !followCapable ? "HEAD UNAVAILABLE" : snap.headFollowPaused ? "RESUME HEAD" : "HEAD STARTING",
      snap.headLinked ? "active" : followCapable ? "ready" : "disabled",
    );

    this.acquired = Math.max(0, this.acquired - dt);
    const light = ready && this.acquired > 0 && !this.reduceMotion.matches;
    const videoDims = ready && video ? `${video.videoWidth}x${video.videoHeight}` : "";
    const key = JSON.stringify([
      readout.perceptionPhase,
      readout.embodimentPhase,
      readout.headline,
      readout.subline,
      readout.subsystems.battery.label,
      readout.subsystems.tiltServo.label,
      readout.subsystems.driveChassis.label,
      readout.subsystems.actLight.label,
      snap.ackSeq,
      snap.sentSeq,
      snap.displayZoom,
      snap.estopLatched,
      snap.xrPresenting,
      state.health.tempC,
      state.health.camera,
      alarm,
      this.assetError,
      light,
      videoDims,
    ]);
    if (key === this.lastVisual) return;
    this.lastVisual = key;

    if (ready) {
      this.paintBezelHud(readout, snap, videoDims);
    } else {
      this.paintOpticsScreen(readout, snap, state);
    }
    this.paintRail(readout, snap, light);
    this.paintStatus(readout, snap, state, problem?.text ?? "");
  }

  private paintBezelHud(readout: EmbodimentReadout, snap: CockpitSnapshot, dims: string): void {
    const { ctx, texture } = this.bezelHud;
    const W = 1280, H = 720;
    ctx.clearRect(0, 0, W, H);

    // Subtle Lai Prajam Yam corner registration ticks (leaving >94% video unobstructed)
    drawCornerBrackets(ctx, 22, 22, W - 44, H - 44, 34, snap.headLinked ? P.statusOk : "rgba(201, 164, 92, 0.72)");

    // Minimal top-left live source pill + top-right active actuator pill (shifted clear of desktop header)
    roundRect(ctx, 40, 66, 360, 36, 18);
    ctx.fillStyle = "rgba(16, 13, 14, 0.78)";
    ctx.fill();
    ctx.strokeStyle = "rgba(126, 211, 155, 0.55)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(62, 84, 5, 0, Math.PI * 2);
    ctx.fillStyle = P.statusOk;
    ctx.fill();
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    text(ctx, `LIVE OPTICS · ${dims} · ${readout.hardwareKind.toUpperCase()}`, 78, 85, 16, P.warmIvory, VEIL_MONO, 600);

    roundRect(ctx, W - 360, 66, 320, 36, 18);
    ctx.fillStyle = "rgba(16, 13, 14, 0.78)";
    ctx.fill();
    ctx.strokeStyle = snap.headLinked ? P.statusOk : "rgba(201, 164, 92, 0.45)";
    ctx.stroke();
    ctx.textAlign = "right";
    const rightTag = snap.headLinked
      ? `HEAD ${signed(snap.headPose.yaw)}° / ${signed(snap.headPose.pitch)}° · ZOOM ${snap.displayZoom.toFixed(1)}x`
      : `ZOOM ${snap.displayZoom.toFixed(1)}x · ${snap.lightOn ? "LIGHT ON" : "HEAD HOLDING"}`;
    text(ctx, rightTag, W - 58, 85, 16, snap.headLinked ? P.statusOk : P.champagne, VEIL_MONO, 600);
    ctx.textAlign = "left";
    texture.needsUpdate = true;
  }

  private paintOpticsScreen(readout: EmbodimentReadout, snap: CockpitSnapshot, state: AppState): void {
    const { ctx, texture } = this.shutter;
    const W = 1280, H = 720;
    const field = ctx.createRadialGradient(W / 2, H * 0.42, 40, W / 2, H / 2, W * 0.65);
    field.addColorStop(0, "#241015");
    field.addColorStop(0.56, "#140C0E");
    field.addColorStop(1, "#100D0E");
    ctx.fillStyle = field;
    ctx.fillRect(0, 0, W, H);

    // Low-contrast Thai Prajam Yam background engraving
    drawSubtleThaiEngraving(ctx, 48, 48, W - 96, H - 96, 96, "rgba(152, 115, 61, 0.045)");

    // Optical reticle background (calibrated aperture lines + 4-fold Prajam Yam index ticks)
    ctx.strokeStyle = "rgba(201, 164, 92, 0.11)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, 230, 0, Math.PI * 2);
    ctx.arc(W / 2, H / 2, 185, 0, Math.PI * 2);
    ctx.moveTo(W / 2 - 320, H / 2);
    ctx.lineTo(W / 2 + 320, H / 2);
    ctx.moveTo(W / 2, H / 2 - 220);
    ctx.lineTo(W / 2, H / 2 + 220);
    ctx.stroke();

    // Subtle stepped corner ornaments
    drawCornerBrackets(ctx, 34, 34, W - 68, H - 68, 34, "rgba(201, 164, 92, 0.62)");

    // Header badge: State 1 (Initializing) vs State 3 (Camera Unavailable)
    const isInit = readout.perceptionPhase === "initializing";
    const isErr = !isInit && readout.hardwareKind !== "simulated";
    const badgeColor = isInit ? P.statusWarn : readout.hardwareKind === "simulated" ? P.imperialGold : P.statusErr;
    const badgeText = isInit ? "STATE 01 · INITIALIZING PERCEPTION" : "STATE 03 · OPTICAL PERCEPTION UNAVAILABLE";

    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    roundRect(ctx, W / 2 - 260, 128, 520, 40, 20);
    ctx.fillStyle = isErr ? "rgba(165, 30, 50, 0.34)" : "rgba(41, 16, 22, 0.65)";
    ctx.fill();
    ctx.strokeStyle = badgeColor;
    ctx.lineWidth = 1.8;
    ctx.stroke();
    text(ctx, badgeText, W / 2, 149, 19, badgeColor, VEIL_MONO, 700);

    // Primary truthful heading (NO giant VEIL logo, NO fake camera feed)
    text(ctx, readout.headline, W / 2, 206, 36, P.warmIvory, VEIL_FONT, 700);
    text(ctx, readout.subline, W / 2, 250, 23, P.champagne, VEIL_MONO, 600);

    // Structured Diagnostics Card
    const cardX = 124, cardY = 288, cardW = W - 248, cardH = 300;
    roundRect(ctx, cardX, cardY, cardW, cardH, 12);
    ctx.fillStyle = "rgba(18, 11, 13, 0.88)";
    ctx.fill();
    ctx.strokeStyle = "rgba(152, 115, 61, 0.42)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = "left";
    let rowY = cardY + 52;
    for (const row of readout.diagnostics) {
      text(ctx, row.label, cardX + 34, rowY, 17, P.mutedIvory, VEIL_MONO, 700);
      ctx.save();
      ctx.beginPath();
      ctx.rect(cardX + 250, rowY - 20, cardW - 280, 40);
      ctx.clip();
      text(ctx, row.value, cardX + 254, rowY, 20, toneColor(row.tone), VEIL_MONO, 600);
      ctx.restore();
      ctx.fillStyle = "rgba(152, 115, 61, 0.18)";
      ctx.fillRect(cardX + 34, rowY + 30, cardW - 68, 1);
      rowY += 68;
    }

    // Recovery guidance footer
    ctx.textAlign = "center";
    const recovery = snap.estopLatched
      ? "EMERGENCY STOP LATCHED — Clear E-STOP before resuming robot actuators"
      : readout.canActivateAutoplay
        ? "Browser blocked autoplay — tap the camera status control to activate optical feed"
        : readout.canRetryCamera
          ? "Check Pi MediaMTX publisher (/cam/whep) or select RETRY OPTICS"
          : readout.hardwareKind === "simulated"
            ? "Simulated link verified · Connect Raspberry Pi + MediaMTX for physical camera perception"
            : `Robot identity: CN360 · ${state.link.serverVersion || "Protocol v1"}`;
    text(ctx, recovery, W / 2, 628, 19, snap.estopLatched ? P.statusErr : P.mutedIvory, VEIL_FONT, 500);
    if (this.assetError) text(ctx, "Chamber GLB assets unavailable", W / 2, 666, 17, P.statusErr, VEIL_MONO, 600);
    texture.needsUpdate = true;
  }

  private paintRail(readout: EmbodimentReadout, snap: CockpitSnapshot, acquired: boolean): void {
    const { ctx, texture } = this.rail;
    const W = 1120, H = 112;
    ctx.clearRect(0, 0, W, H);
    roundRect(ctx, 4, 24, W - 8, 66, 12);
    ctx.fillStyle = "rgba(22, 11, 14, 0.92)";
    ctx.fill();
    ctx.strokeStyle = snap.headLinked ? P.statusOk : "rgba(201, 164, 92, 0.56)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = acquired || snap.headLinked ? P.statusOk : P.imperialGold;
    ctx.save();
    ctx.translate(20, 39);
    ctx.scale(0.55, 0.55);
    ctx.fill(new Path2D(registerPath));
    ctx.restore();

    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const owner = snap.robotSource === "mock" ? "VR · SIMULATION" : "VR PRIMARY · ROBOT LINK OWNED";
    text(ctx, owner, 68, 57, 22, P.champagne, VEIL_MONO, 700);
    ctx.textAlign = "right";
    text(ctx, `${readout.subline.toUpperCase()}  ·  ${snap.headLinked ? "HEAD FOLLOWING" : "HEAD HOLDING"}`, W - 26, 57, 21, P.warmIvory, VEIL_MONO, 600);
    ctx.textAlign = "left";
    texture.needsUpdate = true;
  }

  private paintStatus(readout: EmbodimentReadout, snap: CockpitSnapshot, state: AppState, problem: string): void {
    const { ctx, texture } = this.status;
    const W = 960, H = 322;
    ctx.clearRect(0, 0, W, H);
    drawVeilPanelFrame(ctx, W, H, { radius: 12, bgTop: "#200F14", bgBot: "#100D0E", engraved: true });

    // Header row with subtle Deep Burgundy band (inset clear of Thai corner brackets)
    ctx.fillStyle = "rgba(88, 15, 32, 0.34)";
    ctx.fillRect(14, 14, W - 28, 50);
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    text(ctx, "CN360  ·  EMBODIED BODY & SENSOR STATE", 48, 39, 22, P.champagne, VEIL_MONO, 700);

    const badge = readout.hardwareKind === "hardware" ? "REAL HARDWARE"
      : readout.hardwareKind === "simulated" ? "SIMULATED" : "UNVERIFIED";
    const badgeCol = readout.hardwareKind === "hardware" ? P.statusOk
      : readout.hardwareKind === "simulated" ? P.statusWarn : P.mutedIvory;
    roundRect(ctx, W - 234, 20, 204, 36, 18);
    ctx.fillStyle = "rgba(16, 13, 14, 0.65)";
    ctx.fill();
    ctx.strokeStyle = badgeCol;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = "center";
    text(ctx, badge, W - 132, 39, 17, badgeCol, VEIL_MONO, 700);

    // Strictly isolated 3-column grid (zero overlap guaranteed by clip rects)
    const cols: Array<{ x: number; w: number; title: string; lines: Array<[string, string]> }> = [
      {
        x: 46,
        w: 274,
        title: "POWER & LINK",
        lines: [
          [`BATT  ${readout.subsystems.battery.label}`, toneColor(readout.subsystems.battery.state)],
          [
            state.health.state === "ok"
              ? `PI ${state.health.tempC !== null ? state.health.tempC.toFixed(1) + "°C" : "OK"} · CAM ${state.health.camera.toUpperCase()}`
              : `HEALTH: ${state.health.state.toUpperCase()}`,
            state.health.problems.length ? P.statusErr : P.mutedIvory,
          ],
          [`ACK #${snap.ackSeq ?? "--"} / TX #${snap.sentSeq}`, snap.telemetryFresh ? P.warmIvory : P.mutedIvory],
        ],
      },
      {
        x: 336,
        w: 292,
        title: "ACTUATORS (CMD)",
        lines: [
          [readout.subsystems.driveChassis.label, toneColor(readout.subsystems.driveChassis.state)],
          [readout.subsystems.tiltServo.label, toneColor(readout.subsystems.tiltServo.state)],
          [readout.subsystems.actLight.label, toneColor(readout.subsystems.actLight.state)],
        ],
      },
      {
        x: 652,
        w: 280,
        title: "SENSING TRUTH",
        lines: [
          [`OPTICS: ${readout.perceptionPhase === "perception_active" ? "LIVE" : "OFFLINE"}`, toneColor(readout.subsystems.optics.state)],
          ["JOINTS: NOT EQUIPPED", P.mutedIvory],
          ["DEPTH / ODOM: UNAVAILABLE", P.mutedIvory],
        ],
      },
    ];

    for (let i = 0; i < cols.length; i++) {
      const col = cols[i];
      if (i > 0) {
        ctx.fillStyle = "rgba(152, 115, 61, 0.24)";
        ctx.fillRect(col.x - 14, 78, 1.5, 190);
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(col.x, 72, col.w, 200);
      ctx.clip();
      ctx.textAlign = "left";
      text(ctx, col.title, col.x, 92, 17, P.imperialGold, VEIL_MONO, 700);
      let y = 136;
      for (const [val, color] of col.lines) {
        text(ctx, val, col.x, y, 18, color, VEIL_MONO, 600);
        y += 48;
      }
      ctx.restore();
    }

    // Bottom status bar (E-STOP / active embodiment / health fault)
    drawOrnamentalDivider(ctx, 46, 272, W - 92, "rgba(201, 164, 92, 0.24)");
    ctx.textAlign = "left";
    const footerText = snap.estopLatched
      ? "SAFETY: E-STOP LATCHED — MOTORS LOCKED"
      : problem
        ? `FAULT: ${problem}`
        : snap.headLinked
          ? snap.driveArmed
            ? "EMBODIED: HEAD FOLLOWING · ROVERC DRIVE ARMED"
            : "EMBODIED: ROBOT HEAD FOLLOWS YOUR HEAD (PAN/TILT ±80°)"
          : snap.driveArmed
            ? "EMBODIED: ROVERC DRIVE ARMED"
            : "EMBODIED STANDBY · HEAD HOLDING";
    const footerColor = snap.estopLatched || problem
      ? P.statusErr
      : snap.headLinked || snap.driveArmed ? P.statusOk : P.mutedIvory;
    ctx.save();
    ctx.beginPath();
    ctx.rect(46, 276, W - 92, 36);
    ctx.clip();
    text(ctx, footerText, 46, 296, 17, footerColor, VEIL_MONO, 600);
    ctx.restore();

    texture.needsUpdate = true;
  }

  dispose(): void {
    this.ended = true;
    this.audio.dispose();
  }
}

function signed(v: number): string {
  return `${v >= 0 ? "+" : ""}${v.toFixed(0)}`;
}
