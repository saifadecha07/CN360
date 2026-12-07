/**
 * One scene for both desktop 360° viewing and WebXR immersive VR.
 *
 * Content sources (always labelled in the UI):
 *  - "simulated": procedural crawlspace (buildCrawlspace)
 *  - "recorded":  an equirectangular image the operator loads from disk
 *  - "live":      the robot camera (WebRTC <video>) on a screen that follows
 *                 the *commanded* pan/tilt direction, clamped to servo limits
 *
 * View orientation (mouse drag on desktop, head pose in XR) is converted to
 * HEAD commands by the caller via onHead().
 */
import * as THREE from "three";
import { createRenderer, disposeTree, type RendererHandle } from "./renderer";
import { buildCrawlspace, type Crawlspace } from "./crawlspace";
import { buildPavilion } from "./pavilion";
import { buildMascot3D, type Mascot3D } from "./mascot3d";
import { mascotSVG, type MascotPose } from "../brand/mascot";
import { LIMITS, clamp } from "../services/protocol";
import { buttonPressed, quatToHead, readThumbstick, stickToDrive } from "../services/locomotion";

export type ContentSource = "simulated" | "recorded" | "live";

/** Raw controller state, surfaced in the HUD and the desktop test bench. */
export interface XRInputState {
  hand: string;
  x: number;
  y: number;
  grip: boolean;
  source: "stick" | "touchpad" | "none";
}

export interface ImmersiveCallbacks {
  onHead(h: { yaw: number; pitch: number; roll: number }): void;
  onXRChange(presenting: boolean): void;
  /** XR controller input. Drive only reported while the grip (dead-man) is held. */
  onXRInput(i: { drive: { linear: number; angular: number; strafe: number } | null; toggleLight: boolean; input: XRInputState }): void;
  hudLines(): string[];
  /** Optional world-locked info panel in XR (to the left): preflight checks + Lom's line. */
  panel?(): XRPanel;
}

export interface XRPanel {
  title: string;
  rows: Array<{ label: string; state: "pass" | "pending" | "fail" | "info"; detail?: string }>;
  lom?: { pose: MascotPose; title: string; text: string };
}

const DEG = Math.PI / 180;

export class ImmersiveView {
  private handle: RendererHandle;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(75, 1, 0.02, 200);
  private clock = new THREE.Clock();
  private crawl: Crawlspace | null = null;
  private recordedTex: THREE.Texture | null = null;
  private liveRoot = new THREE.Group();
  private screen: THREE.Mesh;
  private noSignal: THREE.CanvasTexture;
  private videoTex: THREE.VideoTexture | null = null;
  private hud: { mesh: THREE.Mesh; tex: THREE.CanvasTexture; ctx: CanvasRenderingContext2D; last: number };
  private look = { yaw: 0, pitch: 0 };
  private yawOffset = 0;
  private screenDir = { yaw: 0, pitch: 0 };
  private source: ContentSource = "simulated";
  private cleanup: Array<() => void> = [];
  private session: XRSession | null = null;
  private prevButtons = new Map<string, boolean>();
  private prevGrip = false;
  /** Lom, the companion. Simulated preview only; never in the live view. */
  private lom: Mascot3D | null = null;
  private lomWanted = true;
  private reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
  /** World-locked side panel for XR (HTML is invisible in a headset). */
  private info: { mesh: THREE.Mesh; tex: THREE.CanvasTexture; ctx: CanvasRenderingContext2D; last: number; key: string } | null = null;
  private lomImages = new Map<MascotPose, HTMLImageElement>();

  constructor(private host: HTMLElement, private cb: ImmersiveCallbacks, initialSource: ContentSource = "simulated") {
    this.handle = createRenderer(host, { xr: true });
    const r = this.handle.renderer;
    r.xr.setReferenceSpaceType("local");
    r.toneMappingExposure = 1.05;
    this.scene.add(this.camera);
    this.scene.fog = new THREE.Fog(0x050506, 4, 22);

    // Live screen (16:9) placed 3 m away; follows commanded pan/tilt.
    this.noSignal = this.textTexture(["VEIL · 360°", "Waiting for robot camera"]);
    this.screen = new THREE.Mesh(
      new THREE.PlaneGeometry(3.2, 1.8),
      new THREE.MeshBasicMaterial({ map: this.noSignal, toneMapped: false }),
    );
    this.screen.position.set(0, 0, -3);
    const pivot = new THREE.Group();
    pivot.name = "screen-pivot";
    pivot.add(this.screen);
    this.liveRoot.add(pivot);
    // A still, dark Thai pavilion frames the feed (no motion: VR comfort).
    this.liveRoot.add(buildPavilion());

    // HUD panel used inside XR (HTML overlays are not visible in a headset).
    const c = document.createElement("canvas");
    c.width = 1024; c.height = 256;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const hudMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.0, 0.25),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthTest: false }),
    );
    hudMesh.renderOrder = 10;
    hudMesh.visible = false;
    this.scene.add(hudMesh);
    this.hud = { mesh: hudMesh, tex, ctx: c.getContext("2d")!, last: 0 };

    if (cb.panel) {
      const pc = document.createElement("canvas");
      pc.width = 720; pc.height = 900;
      const ptex = new THREE.CanvasTexture(pc);
      ptex.colorSpace = THREE.SRGBColorSpace;
      const pmesh = new THREE.Mesh(
        new THREE.PlaneGeometry(0.8, 1.0),
        new THREE.MeshBasicMaterial({ map: ptex, transparent: true, toneMapped: false }),
      );
      pmesh.visible = false;
      this.scene.add(pmesh);
      this.info = { mesh: pmesh, tex: ptex, ctx: pc.getContext("2d")!, last: 0, key: "" };
    }

    this.setSource(initialSource);
    this.bindDesktopLook();

    this.handle.onResize((w, h) => {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    });
    r.setAnimationLoop((_t, frame) => this.frame(frame));
  }

  get canvas(): HTMLCanvasElement { return this.handle.canvas; }
  get presenting(): boolean { return this.handle.renderer.xr.isPresenting; }

  setSource(src: ContentSource, video?: HTMLVideoElement): void {
    this.source = src;
    this.scene.remove(this.liveRoot);
    if (this.lom) this.scene.remove(this.lom.group);
    if (this.crawl) this.scene.remove(this.crawl.group);
    this.scene.background = new THREE.Color(0x050506);

    if (src === "simulated") {
      if (!this.crawl) {
        this.crawl = buildCrawlspace();
        this.camera.add(this.crawl.headlight, this.crawl.headlight.target);
      }
      this.scene.add(this.crawl.group);
      this.scene.fog = new THREE.Fog(0x050506, 3, 20);
      this.placeCompanion();
    } else if (src === "recorded" && this.recordedTex) {
      this.scene.background = this.recordedTex;
      this.scene.fog = null;
    } else if (src === "live") {
      this.scene.add(this.liveRoot);
      this.scene.fog = null;
      this.attachVideo(video ?? null);
    }
  }

  attachVideo(video: HTMLVideoElement | null): void {
    const mat = this.screen.material as THREE.MeshBasicMaterial;
    this.videoTex?.dispose();
    this.videoTex = null;
    if (video && video.srcObject) {
      this.videoTex = new THREE.VideoTexture(video);
      this.videoTex.colorSpace = THREE.SRGBColorSpace;
      mat.map = this.videoTex;
    } else {
      mat.map = this.noSignal;
    }
    mat.needsUpdate = true;
  }

  async loadEquirect(file: File): Promise<void> {
    const url = URL.createObjectURL(file);
    try {
      const tex = await new THREE.TextureLoader().loadAsync(url);
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      this.recordedTex?.dispose();
      this.recordedTex = tex;
      this.setSource("recorded");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /** Show or hide Lom in the simulated preview. Ignored in live and recorded views. */
  setCompanion(visible: boolean): void {
    this.lomWanted = visible;
    if (this.source === "simulated") this.placeCompanion();
  }

  private placeCompanion(): void {
    if (!this.lomWanted) { if (this.lom) this.scene.remove(this.lom.group); return; }
    if (!this.lom) {
      this.lom = buildMascot3D(0.38);
      // Standing on the crawlspace floor, ahead and to the left: visible, never centred.
      this.lom.group.position.set(-0.5, -0.28, -1.55);
      this.lom.group.lookAt(0, -0.28, 0);
    }
    this.scene.add(this.lom.group);
  }

  setHeadlight(level01: number): void {
    this.crawl?.setHeadlight(level01);
  }

  /** Point the live screen at the commanded (already clamped) head direction. */
  setCommandedHead(yaw: number, pitch: number): void {
    this.screenDir = { yaw, pitch };
  }

  recenter(): void {
    if (this.presenting) this.yawOffset += this.viewerHead().yaw;
    else { this.look.yaw = 0; this.look.pitch = 0; }
  }

  zoom(deltaFov: number): void {
    this.camera.fov = clamp(this.camera.fov + deltaFov, 35, 95);
    this.camera.updateProjectionMatrix();
  }

  async enterXR(): Promise<void> {
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (!xr) throw new Error("WebXR is not available in this browser");
    const session = await xr.requestSession("immersive-vr", { optionalFeatures: ["local-floor"] });
    this.session = session;
    session.addEventListener("end", () => {
      this.session = null;
      this.yawOffset = 0;
      this.prevGrip = false;
      this.hud.mesh.visible = false;
      if (this.info) this.info.mesh.visible = false;
      this.cb.onXRChange(false);
    });
    await this.handle.renderer.xr.setSession(session);
    this.hud.mesh.visible = true;
    if (this.info) { this.info.mesh.visible = true; this.info.key = ""; }
    this.cb.onXRChange(true);
  }

  exitXR(): void { void this.session?.end(); }

  private viewerHead(): { yaw: number; pitch: number; roll: number } {
    const q = this.presenting ? this.handle.renderer.xr.getCamera().quaternion : this.camera.quaternion;
    return quatToHead(q);
  }

  private bindDesktopLook(): void {
    const el = this.handle.canvas;
    let dragging = false, lx = 0, ly = 0;
    const down = (e: PointerEvent) => { dragging = true; lx = e.clientX; ly = e.clientY; el.setPointerCapture(e.pointerId); el.style.cursor = "grabbing"; };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      const k = 0.15 * (this.camera.fov / 75);
      this.look.yaw += (e.clientX - lx) * k;   // drag right → look left (grab the world)
      this.look.pitch = clamp(this.look.pitch + (e.clientY - ly) * k, -80, 80);
      lx = e.clientX; ly = e.clientY;
    };
    const up = () => { dragging = false; el.style.cursor = "grab"; };
    const wheel = (e: WheelEvent) => { e.preventDefault(); this.zoom(Math.sign(e.deltaY) * 4); };
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      const step = 5;
      if (e.key === "ArrowLeft") this.look.yaw += step;
      else if (e.key === "ArrowRight") this.look.yaw -= step;
      else if (e.key === "ArrowUp") this.look.pitch = clamp(this.look.pitch + step, -80, 80);
      else if (e.key === "ArrowDown") this.look.pitch = clamp(this.look.pitch - step, -80, 80);
      else if (e.key === "+" || e.key === "=") this.zoom(-5);
      else if (e.key === "-") this.zoom(5);
      else return;
      e.preventDefault();
    };
    el.style.cursor = "grab";
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("wheel", wheel, { passive: false });
    window.addEventListener("keydown", key);
    this.cleanup.push(() => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("wheel", wheel);
      window.removeEventListener("keydown", key);
    });
  }

  private frame(frame?: XRFrame): void {
    const dt = Math.min(this.clock.getDelta(), 0.1);
    if (!this.presenting) {
      this.camera.rotation.set(this.look.pitch * DEG, this.look.yaw * DEG, 0, "YXZ");
    }

    const raw = this.viewerHead();
    const head = { yaw: raw.yaw - this.yawOffset, pitch: raw.pitch, roll: raw.roll };
    this.cb.onHead(head);

    // Live screen follows commanded direction (servo limits make it stop at the edges).
    const pivot = this.screen.parent!;
    const ty = -clamp(this.screenDir.yaw, LIMITS.yaw.min, LIMITS.yaw.max) * DEG - this.yawOffset * DEG;
    const tp = -clamp(this.screenDir.pitch, LIMITS.pitch.min, LIMITS.pitch.max) * DEG;
    pivot.rotation.order = "YXZ";
    pivot.rotation.y = THREE.MathUtils.damp(pivot.rotation.y, ty, 8, dt);
    pivot.rotation.x = THREE.MathUtils.damp(pivot.rotation.x, tp, 8, dt);

    if (this.lom?.group.parent) this.lom.update(this.clock.elapsedTime, this.reducedMotion);

    if (this.presenting) {
      this.updateHud();
      this.updateInfoPanel();
      if (frame) this.readControllers(frame);
    }
    this.handle.renderer.render(this.scene, this.camera);
  }

  private updateHud(): void {
    const xrCam = this.handle.renderer.xr.getCamera();
    // Body-locked: below the line of sight, follows yaw lazily.
    const e = new THREE.Euler().setFromQuaternion(xrCam.quaternion, "YXZ");
    const m = this.hud.mesh;
    const yaw = e.y;
    const target = new THREE.Vector3(Math.sin(yaw) * -1.3, -0.55, Math.cos(yaw) * -1.3).add(xrCam.position);
    m.position.lerp(target, 0.08);
    m.lookAt(xrCam.position);

    const now = performance.now();
    if (now - this.hud.last < 500) return;
    this.hud.last = now;
    const g = this.hud.ctx;
    g.clearRect(0, 0, 1024, 256);
    // Monochrome glass: rounded panel, Prajam Yam diamond marker, status colour only for LIVE / DRIVING.
    roundRect(g, 2, 2, 1020, 252, 36);
    g.fillStyle = "rgba(9,9,9,0.86)"; g.fill();
    g.strokeStyle = "rgba(255,255,255,0.16)"; g.lineWidth = 2; g.stroke();
    const lines = this.cb.hudLines();
    const live = /^LIVE/.test(lines[0] ?? "");
    g.save();
    g.translate(54, 52); g.rotate(Math.PI / 4);
    g.strokeStyle = live ? "#8fcfa6" : "#f5f5f3"; g.lineWidth = 3; g.strokeRect(-8, -8, 16, 16);
    g.restore();
    g.font = "700 32px Inter Variable, Inter, system-ui, sans-serif";
    g.fillStyle = "#f5f5f3";
    g.fillText((lines[0] ?? "").toUpperCase(), 84, 63);
    g.fillStyle = "rgba(255,255,255,0.12)"; g.fillRect(40, 88, 944, 2);
    g.font = "500 27px Inter Variable, Inter, system-ui, sans-serif";
    lines.slice(1, 4).forEach((l, i) => {
      g.fillStyle = /DRIVING/.test(l) ? "#ee8576" : "#bdbdbb";
      g.fillText(l, 40, 132 + i * 42);
    });
    this.hud.tex.needsUpdate = true;
  }

  /** World-locked 55° to the left of "forward" (follows recenter), so it never covers the feed. */
  private updateInfoPanel(): void {
    const info = this.info;
    if (!info || !this.cb.panel) return;
    // Forward after a recenter is rotation -yawOffset (head yaw + = right), as for the live screen.
    const a = (55 - this.yawOffset) * DEG;
    const d = 1.7;
    const base = this.handle.renderer.xr.getCamera().position;
    info.mesh.position.set(-Math.sin(a) * d, base.y - 0.1, -Math.cos(a) * d);
    info.mesh.lookAt(0, base.y - 0.1, 0);

    const now = performance.now();
    if (now - info.last < 1000) return;
    info.last = now;
    const p = this.cb.panel();
    const key = JSON.stringify(p);
    if (key === info.key) return;
    info.key = key;
    const img = p.lom ? this.lomImage(p.lom.pose, () => { info.key = ""; info.last = 0; }) : null;
    drawInfoPanel(info.ctx, p, img);
    info.tex.needsUpdate = true;
  }

  private lomImage(pose: MascotPose, onLoad: () => void): HTMLImageElement {
    let img = this.lomImages.get(pose);
    if (!img) {
      img = new Image(200, 240);
      img.onload = onLoad;
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(mascotSVG({ pose }).replace("<svg ", '<svg width="200" height="240" '))}`;
      this.lomImages.set(pose, img);
    }
    return img;
  }

  private readControllers(_frame: XRFrame): void {
    const session = this.session;
    if (!session) return;
    const sources = [...session.inputSources];
    // Left hand is the driving hand. If a runtime exposes only one controller,
    // use whichever hand it reports rather than silently disabling driving.
    const left = sources.find((s) => s.handedness === "left" && s.gamepad);
    const right = sources.find((s) => s.handedness === "right" && s.gamepad);
    const driveSrc = left ?? right ?? null;

    let drive: { linear: number; angular: number; strafe: number } | null = null;
    let toggleLight = false;
    const diag: XRInputState = { hand: driveSrc?.handedness ?? "none", x: 0, y: 0, grip: false, source: "none" };

    if (driveSrc?.gamepad) {
      const gp = driveSrc.gamepad;
      const stick = readThumbstick(gp);
      const grip = buttonPressed(gp, 1); // xr-standard: buttons[1] = squeeze/grip
      diag.hand = driveSrc.handedness;
      diag.x = stick.x;
      diag.y = stick.y;
      diag.grip = grip;
      diag.source = stick.source;
      if (grip) {
        // Thumbstick is forward/back only; head yaw rotates the base in place.
        drive = { ...stickToDrive(0, stick.y), strafe: 0 };
        if (!this.prevGrip) this.pulse(gp);
      }
      this.prevGrip = grip;
    }

    for (const src of sources) {
      const gp = src.gamepad;
      if (!gp) continue;
      const edge = (i: number) => {
        const key = `${src.handedness}:${i}`;
        const now = buttonPressed(gp, i);
        const was = this.prevButtons.get(key) ?? false;
        this.prevButtons.set(key, now);
        return now && !was;
      };
      if (src.handedness === "left") {
        if (edge(5)) this.exitXR();            // Y button
      } else if (src.handedness === "right") {
        if (edge(4)) toggleLight = true;       // A button
        if (edge(5)) this.recenter();          // B button
      }
    }
    this.cb.onXRInput({ drive, toggleLight, input: diag });
  }

  /** Short haptic tick when the dead-man is squeezed. Not all runtimes have actuators. */
  private pulse(gp: Gamepad): void {
    try {
      const actuators = (gp as Gamepad & { hapticActuators?: Array<{ pulse?: (value: number, duration: number) => Promise<boolean> }> }).hapticActuators;
      void actuators?.[0]?.pulse?.(0.35, 40)?.catch?.(() => {});
    } catch { /* haptics are optional */ }
  }

  private textTexture(lines: string[]): THREE.CanvasTexture {
    const c = document.createElement("canvas");
    c.width = 1280; c.height = 720;
    const g = c.getContext("2d")!;
    g.fillStyle = "#070707"; g.fillRect(0, 0, 1280, 720);
    // Faint ventilation-lattice texture, so "no signal" never looks like a black frame of video.
    g.strokeStyle = "rgba(255,255,255,0.045)"; g.lineWidth = 1.5;
    for (let y = 0; y < 720; y += 48) for (let x = 0; x < 1280; x += 48) {
      g.strokeRect(x + 6, y + 6, 36, 36);
      g.beginPath(); g.moveTo(x + 24, y + 12); g.lineTo(x + 24, y + 36); g.moveTo(x + 12, y + 24); g.lineTo(x + 36, y + 24); g.stroke();
    }
    roundRect(g, 40, 40, 1200, 640, 40);
    g.strokeStyle = "rgba(245,245,243,0.4)"; g.lineWidth = 3; g.stroke();
    g.textAlign = "center";
    g.fillStyle = "#f5f5f3"; g.font = "700 76px Inter Variable, Inter, system-ui, sans-serif"; g.fillText(lines[0].toUpperCase(), 640, 360);
    g.fillStyle = "#8c8c8a"; g.font = "500 30px Inter Variable, Inter, system-ui, sans-serif"; g.fillText(lines[1] ?? "", 640, 430);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  dispose(): void {
    this.exitXR();
    this.cleanup.forEach((f) => f());
    this.videoTex?.dispose();
    this.recordedTex?.dispose();
    this.lom?.dispose();
    if (this.info) { this.info.tex.dispose(); this.scene.remove(this.info.mesh); (this.info.mesh.material as THREE.Material).dispose(); this.info.mesh.geometry.dispose(); }
    if (this.lom) this.scene.remove(this.lom.group);
    if (this.crawl) disposeTree(this.crawl.group);
    disposeTree(this.liveRoot);
    disposeTree(this.scene);
    this.handle.dispose();
    this.host.replaceChildren();
  }

  get currentSource(): ContentSource { return this.source; }
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number, maxLines: number): void {
  const words = text.split(" ");
  let line = "", n = 0;
  for (const w of words) {
    const t = line ? `${line} ${w}` : w;
    if (g.measureText(t).width > maxW && line) {
      g.fillText(n === maxLines - 1 ? `${line}…` : line, x, y + n * lh);
      if (++n >= maxLines) return;
      line = w;
    } else line = t;
  }
  if (line) g.fillText(line, x, y + n * lh);
}

/** Draw the XR side panel (720 × 900). Exported for visual checks without a headset. */
export function drawInfoPanel(g: CanvasRenderingContext2D, p: XRPanel, img: HTMLImageElement | null): void {
  const W = 720, H = 900;
  g.clearRect(0, 0, W, H);
  roundRect(g, 2, 2, W - 4, H - 4, 44);
  g.fillStyle = "rgba(9,9,9,0.9)"; g.fill();
  g.strokeStyle = "rgba(255,255,255,0.16)"; g.lineWidth = 2; g.stroke();
  g.textAlign = "left";
  g.fillStyle = "#8c8c8a"; g.font = "600 22px Inter Variable, Inter, system-ui, sans-serif";
  g.fillText(p.title.toUpperCase(), 48, 70);
  let y = 120;
  const dot: Record<string, string> = { pass: "#8fcfa6", fail: "#ee8576", pending: "#ddc77c", info: "#8c8c8a" };
  for (const r of p.rows.slice(0, 8)) {
    g.beginPath(); g.arc(60, y - 9, 9, 0, Math.PI * 2);
    if (r.state === "info") { g.strokeStyle = dot.info; g.lineWidth = 2; g.setLineDash([4, 4]); g.stroke(); g.setLineDash([]); }
    else { g.fillStyle = dot[r.state]; g.fill(); }
    g.fillStyle = "#f5f5f3"; g.font = "600 28px Inter Variable, Inter, system-ui, sans-serif";
    g.fillText(r.label, 86, y);
    if (r.detail) {
      g.fillStyle = "#8c8c8a"; g.font = "500 20px Inter Variable, Inter, system-ui, sans-serif";
      g.fillText(r.detail.length > 46 ? `${r.detail.slice(0, 45)}…` : r.detail, 86, y + 28);
    }
    y += 70;
  }
  if (p.lom) {
    g.fillStyle = "rgba(255,255,255,0.1)"; g.fillRect(48, H - 250, W - 96, 2);
    if (img?.complete && img.naturalWidth) g.drawImage(img, 40, H - 225, 150, 180);
    g.fillStyle = "#f5f5f3"; g.font = "600 28px Inter Variable, Inter, system-ui, sans-serif";
    wrap(g, p.lom.title, 210, H - 190, W - 260, 34, 2);
    g.fillStyle = "#bdbdbb"; g.font = "500 22px Inter Variable, Inter, system-ui, sans-serif";
    wrap(g, p.lom.text, 210, H - 115, W - 260, 28, 3);
  }
}
