/**
 * VEIL 3D Fixed Cockpit Architecture.
 *
 * Combines Blender-authored architectural GLB geometry, procedural PBR materials,
 * calibrated directional/indirect lighting, tactile 3D console controls, and
 * dynamic CanvasTextures. Origin (0, 0, 0) is the seated operator's eye level
 * looking toward -Z.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { AppState } from "../app/store";
import { createVeilMaterialLibrary, type VeilMaterialLibrary } from "../three/veilMaterials";
import { disposeTree } from "../three/renderer";
import { companionFace } from "../three/companionFace";
import { createCompanionMotion, type CompanionMotion } from "../three/companionMotion";
import { companionAdvice, type Mood } from "./companionAdvice";
import { EmbodimentScene } from "./embodimentScene";
import { VEIL_FONT, VEIL_HEX, VEIL_PALETTE as P, drawCornerBrackets, roundRect } from "./palette";
import {
  drawHeaderBanner,
  drawInVRHud,
  drawLeftStatusDisplay,
  drawMainFallback,
  drawRightCameraDisplay,
  drawSideWallDisplay,
  drawTourCard,
  drawVRControlsGuide,
} from "./panelRenderer";
import type { CockpitSnapshot } from "./safetyController";
import type { TourStop } from "./tourGuide";
import type { XRControllerDiag } from "./xrInteraction";

export type CockpitActionId =
  | "veil-drive"
  | "veil-follow"
  | "veil-recenter"
  | "veil-controls"
  | "veil-stop"
  | "veil-zoom-in"
  | "veil-zoom-out"
  | "veil-retry-video"
  | "veil-test"
  | "mode-drive"
  | "mode-veil"
  | "recenter"
  | "toggle-vr"
  | "estop"
  | "estop-reset"
  | "speed-toggle"
  | "move-fwd"
  | "move-back"
  | "move-left"
  | "move-right"
  | "move-stop"
  | "cam-reset"
  | "cam-light"
  | "cam-zoom-in"
  | "cam-zoom-out"
  | "cam-tilt-up"
  | "cam-tilt-down"
  | "toggle-tour"
  | "toggle-controls"
  | "controls-close"
  | "tour-prev"
  | "tour-next"
  | "tour-exit"
  | "companion-interact"
  | "vr-test";

export interface InteractiveTarget {
  id: CockpitActionId;
  mesh: THREE.Mesh;
  holdable?: boolean;
  directInteractive?: boolean;
  touchPadding?: number;
  baseY?: number;
  onVisualState?: (hovered: boolean, pressed: boolean) => void;
}

const ROOT = `${import.meta.env.BASE_URL}veil/`;
const FLOOR_Y = -1.25;
const CEIL_Y = 2.35;
const ROOM_R = 4.65;

/**
 * Create a curved cylindrical arc facing INWARD toward (0, *, 0) with clean
 * non-mirrored UVs (u=0 left -> u=1 right, v=0 bottom -> v=1 top).
 * Center angle 0 = -Z (straight ahead). Positive angle = right (+X), negative = left (-X).
 */
function createInwardArcGeometry(
  radius: number,
  height: number,
  arcRad: number,
  segments = 32,
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= 1; iy++) {
    const v = iy;
    const y = (iy - 0.5) * height;
    for (let ix = 0; ix <= segments; ix++) {
      const u = ix / segments;
      const theta = (u - 0.5) * arcRad;
      const x = Math.sin(theta) * radius;
      const z = -Math.cos(theta) * radius;
      positions.push(x, y, z);
      normals.push(-Math.sin(theta), 0, Math.cos(theta));
      uvs.push(u, v);
    }
  }
  const stride = segments + 1;
  for (let ix = 0; ix < segments; ix++) {
    const a = ix;
    const b = ix + 1;
    const c = ix + stride;
    const d = ix + 1 + stride;
    indices.push(a, b, d, a, d, c);
  }
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function makeCanvasSurface(w: number, h: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
} {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { canvas, ctx, tex };
}

function makeButtonCapTexture(
  label: string,
  sub = "",
  bg = "#201014",
  accent: string = P.imperialGold,
): THREE.CanvasTexture {
  const W = 384, H = 224;
  const { ctx: g, tex } = makeCanvasSurface(W, H);
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, bg);
  grad.addColorStop(0.65, "#130C0E");
  grad.addColorStop(1, "#0D090A");
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);

  // Subtle chamfered inset & stepped gold hairline
  roundRect(g, 8, 8, W - 16, H - 16, 16);
  g.strokeStyle = "rgba(152, 115, 61, 0.45)";
  g.lineWidth = 3;
  g.stroke();

  roundRect(g, 15, 15, W - 30, H - 30, 12);
  g.strokeStyle = "rgba(201, 164, 92, 0.14)";
  g.lineWidth = 1.25;
  g.stroke();

  roundRect(g, 32, 20, W - 64, 7, 3.5);
  g.fillStyle = accent;
  g.fill();

  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = P.warmIvory;
  g.font = `700 ${sub ? 50 : 60}px ${VEIL_FONT}`;
  g.fillText(label, W / 2, sub ? 98 : 118);
  if (sub) {
    g.fillStyle = P.champagne;
    g.font = `600 28px ${VEIL_FONT}`;
    g.fillText(sub, W / 2, 162);
  }
  return tex;
}

export class CockpitRoom {
  readonly group = new THREE.Group();
  readonly targets: InteractiveTarget[] = [];
  readonly materials: VeilMaterialLibrary;

  private mainScreenMat: THREE.MeshBasicMaterial;
  private mainFallback: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture };
  private videoTex: THREE.VideoTexture | null = null;
  private hasLiveVideo = false;
  private currentZoom = 1.0;

  private headerSurf = makeCanvasSurface(1536, 256);
  private leftSurf = makeCanvasSurface(896, 640);
  private rightSurf = makeCanvasSurface(896, 640);
  private sideLeftSurf = makeCanvasSurface(768, 512);
  private sideRightSurf = makeCanvasSurface(768, 512);
  private controlsSurf = makeCanvasSurface(1280, 560);
  private tourSurf = makeCanvasSurface(1280, 520);
  private vrHudSurf = makeCanvasSurface(1024, 176);
  private testPodSurf = makeCanvasSurface(512, 160);
  private buttonCapTextures: THREE.CanvasTexture[] = [];

  private wallCamera = new THREE.Group();
  private driveScene = new THREE.Group();
  private driveFallbackShell = new THREE.Group();
  private driveGlbRoot: THREE.Object3D | null = null;
  private driveKeyLight!: THREE.DirectionalLight;
  readonly embodiment: EmbodimentScene;
  private companionMotion?: CompanionMotion;
  private setFace?: (mood: Mood) => void;
  private reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  private controlsGroup = new THREE.Group();
  private controlsCloseHit!: THREE.Mesh;
  private tourGroup = new THREE.Group();
  private tourHits: THREE.Mesh[] = [];
  readonly vrHudMesh: THREE.Mesh;
  private estopMat: THREE.MeshStandardMaterial;
  private estopCapMesh!: THREE.Mesh;
  private modeDriveMat!: THREE.MeshStandardMaterial;
  private modeVeilMat!: THREE.MeshStandardMaterial;
  private speedMat!: THREE.MeshStandardMaterial;
  private tourBtnMat!: THREE.MeshStandardMaterial;
  private controlsBtnMat!: THREE.MeshStandardMaterial;
  private armStripMat!: THREE.MeshBasicMaterial;
  private camLightLedMat!: THREE.MeshBasicMaterial;
  private estopResetMesh!: THREE.Mesh;
  private testPodLedMat!: THREE.MeshBasicMaterial;
  private testPodPulse = 0;
  private testCount = 0;
  private lastTestMethod: "none" | "ray" | "direct" | "desktop" = "none";

  private ended = false;
  private shadowsEnabled: boolean;
  private onShadowDirty?: () => void;
  private lastDrawnMode: string | null = null;
  private lastHeaderKey = "";
  private lastLeftKey = "";
  private lastRightKey = "";
  private lastSideKey = "";
  private lastMainFallbackKey = "";
  private lastControlsKey = "";
  private lastTourKey = "";
  private lastVrHudKey = "";
  private lastDrawAt = 0;

  constructor(opts: { shadows?: boolean; bump?: boolean; onShadowDirty?: () => void } = {}) {
    this.shadowsEnabled = opts.shadows !== false;
    this.onShadowDirty = opts.onShadowDirty;
    this.group.name = "veil-cockpit-room";
    this.materials = createVeilMaterialLibrary(this.shadowsEnabled, opts.bump !== false);
    this.mainFallback = makeCanvasSurface(1280, 640);
    this.mainScreenMat = new THREE.MeshBasicMaterial({
      map: this.mainFallback.tex,
      toneMapped: false,
    });
    this.estopMat = new THREE.MeshStandardMaterial({
      color: VEIL_HEX.crimson,
      emissive: 0x3a0811,
      emissiveIntensity: 0.55,
      roughness: 0.24,
      metalness: 0.28,
    });

    this.buildLighting();
    this.buildFallbackShell();
    this.buildMainDisplays();
    this.buildSideWallDisplays();
    this.buildCentralOperatorStation();
    this.driveScene.add(...this.group.children.slice());
    this.embodiment = new EmbodimentScene(
      (target) => this.registerTarget(target),
      this.materials,
      this.shadowsEnabled,
      this.onShadowDirty,
    );
    this.group.add(this.driveScene, this.embodiment.group);
    this.vrHudMesh = this.buildVRHudMesh();
    this.buildGuidanceOverlays();
    void this.loadGuideModel();
    void this.loadDriveCockpitAsset();
  }

  private registerTarget(target: InteractiveTarget): void {
    target.mesh.userData.cockpitAction = target.id;
    target.mesh.userData.holdable = !!target.holdable;
    this.targets.push(target);
  }

  private async loadDriveCockpitAsset(): Promise<void> {
    try {
      const loader = new GLTFLoader();
      const { scene } = await loader.loadAsync(`${ROOT}drive-cockpit.glb`);
      if (this.ended) {
        disposeTree(scene);
        return;
      }
      scene.name = "drive-cockpit-glb";
      this.materials.applyMaterialUpgrade(scene, this.shadowsEnabled);
      this.driveGlbRoot = scene;
      this.driveScene.add(scene);
      this.driveFallbackShell.visible = false;
      this.onShadowDirty?.();
    } catch {
      // Keep fallback shell visible if GLB is unavailable
    }
  }

  setShadowsEnabled(enabled: boolean): void {
    this.shadowsEnabled = enabled;
    if (this.driveKeyLight) this.driveKeyLight.castShadow = enabled;
    if (this.driveGlbRoot) {
      this.materials.applyMaterialUpgrade(this.driveGlbRoot, enabled);
    }
    this.embodiment.setShadowsEnabled?.(enabled);
    this.onShadowDirty?.();
  }

  private buildLighting(): void {
    const hemi = new THREE.HemisphereLight(0xf2e1c7, 0x261016, 0.96);
    this.group.add(hemi);

    // Primary overhead directional key (casts clean shadows across console & decks on desktop)
    this.driveKeyLight = new THREE.DirectionalLight(0xffe6c4, 1.42);
    this.driveKeyLight.position.set(0.85, 2.35, 1.25);
    this.driveKeyLight.castShadow = this.shadowsEnabled;
    this.driveKeyLight.shadow.mapSize.set(1024, 1024);
    this.driveKeyLight.shadow.bias = -0.0005;
    this.driveKeyLight.shadow.camera.near = 0.4;
    this.driveKeyLight.shadow.camera.far = 7.5;
    this.driveKeyLight.shadow.camera.left = -2.2;
    this.driveKeyLight.shadow.camera.right = 2.2;
    this.driveKeyLight.shadow.camera.top = 2.0;
    this.driveKeyLight.shadow.camera.bottom = -2.0;
    this.group.add(this.driveKeyLight);

    // Focused console task fill
    const warmDesk = new THREE.PointLight(0xe8c488, 1.38, 3.6, 1.5);
    warmDesk.position.set(0, 0.25, -0.58);
    this.group.add(warmDesk);

    // Rear architectural key (illuminates aft doors, seat yoke, and Chong Lom racks)
    const rearFill = new THREE.PointLight(0xdcb47a, 1.32, 7.2, 1.3);
    rearFill.position.set(0, 0.92, 2.5);
    this.group.add(rearFill);

    // Canopy uplight revealing Ruean Thai ceiling ribs and oculus crown
    const ceilingFill = new THREE.PointLight(0xebca92, 1.85, 7.8, 1.2);
    ceilingFill.position.set(0, 1.25, -0.2);
    this.group.add(ceilingFill);

    // Soft Deep Burgundy ambient architectural fill (uniform tone, zero wall hotspots)
    const burgundyAmbient = new THREE.AmbientLight(0x580f20, 0.30);
    this.group.add(burgundyAmbient);
  }

  private buildFallbackShell(): void {
    // Immediate minimal enclosure while drive-cockpit.glb streams in
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(ROOM_R + 0.3, 48),
      this.materials.matteGraphite,
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR_Y;
    floor.receiveShadow = true;

    const outerWall = new THREE.Mesh(
      new THREE.CylinderGeometry(ROOM_R, ROOM_R, CEIL_Y - FLOOR_Y, 36, 1, true),
      new THREE.MeshStandardMaterial({
        color: 0x160d10,
        roughness: 0.72,
        metalness: 0.25,
        side: THREE.BackSide,
      }),
    );
    outerWall.position.y = (FLOOR_Y + CEIL_Y) / 2;
    this.driveFallbackShell.add(floor, outerWall);
    this.group.add(this.driveFallbackShell);
  }

  private buildMainDisplays(): void {
    const frameMat = this.materials.satinBlackMetal;
    const trimMat = this.materials.architecturalBronze;

    // 1. Main Panoramic Robot Display (curved 3.55 m radius, 64° arc)
    const mainR = 3.55;
    const mainH = 1.92;
    const mainArc = 1.12;
    const mainY = 0.16;

    const mainScreen = new THREE.Mesh(
      createInwardArcGeometry(mainR, mainH, mainArc, 36),
      this.mainScreenMat,
    );
    mainScreen.position.y = mainY;
    this.wallCamera.add(mainScreen);
    this.group.add(this.wallCamera);

    const backShell = new THREE.Mesh(
      createInwardArcGeometry(mainR + 0.045, mainH + 0.12, mainArc + 0.04, 36),
      frameMat,
    );
    backShell.position.y = mainY;
    this.wallCamera.add(backShell);

    for (const dy of [mainH / 2 + 0.055, -mainH / 2 - 0.055]) {
      const trim = new THREE.Mesh(createInwardArcGeometry(mainR - 0.008, 0.022, mainArc + 0.03, 36), trimMat);
      trim.position.y = mainY + dy;
      this.wallCamera.add(trim);
    }

    // 2. Overhead Architectural Header (curved fascia above panoramic screen)
    const headerGeo = createInwardArcGeometry(3.38, 0.48, 0.98, 28);
    const headerMesh = new THREE.Mesh(
      headerGeo,
      new THREE.MeshBasicMaterial({ map: this.headerSurf.tex, transparent: true, toneMapped: false }),
    );
    headerMesh.position.y = 1.56;
    this.group.add(headerMesh);

    // Interactive invisible hit planes for DRIVE / VEIL tabs in the overhead header
    for (const [id, xOff] of [["mode-drive", -0.27], ["mode-veil", 0.27]] as const) {
      const hit = new THREE.Mesh(
        new THREE.PlaneGeometry(0.48, 0.15),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      );
      hit.position.set(xOff, 1.46, -3.33);
      this.group.add(hit);
      this.registerTarget({ id, mesh: hit });
    }

    // 3. Left & Right Wing Displays (angled 45°, mounted to DisplayArms in drive-cockpit.glb)
    const wingY = 0.12;
    const wingArc = 0.45;
    for (const [angle, surf] of [
      [-0.78, this.leftSurf],
      [0.78, this.rightSurf],
    ] as const) {
      const screen = new THREE.Mesh(
        createInwardArcGeometry(3.25, 1.18, wingArc, 16),
        new THREE.MeshBasicMaterial({ map: surf.tex, transparent: true, toneMapped: false }),
      );
      screen.position.y = wingY;
      screen.rotation.y = -angle;
      this.group.add(screen);

      const shell = new THREE.Mesh(createInwardArcGeometry(3.275, 1.24, wingArc + 0.02, 16), frameMat);
      shell.position.y = wingY;
      shell.rotation.y = -angle;
      this.group.add(shell);

      const bezel = new THREE.Mesh(createInwardArcGeometry(3.262, 1.20, wingArc + 0.008, 16), trimMat);
      bezel.position.y = wingY;
      bezel.rotation.y = -angle;
      this.group.add(bezel);
    }
  }

  private buildSideWallDisplays(): void {
    const frameMat = this.materials.satinBlackMetal;
    const trimMat = this.materials.architecturalBronze;
    for (const [angle, surf] of [
      [-1.55, this.sideLeftSurf],
      [1.55, this.sideRightSurf],
    ] as const) {
      const screen = new THREE.Mesh(
        createInwardArcGeometry(4.05, 1.08, 0.42, 12),
        new THREE.MeshBasicMaterial({ map: surf.tex, transparent: true, toneMapped: false }),
      );
      screen.position.y = 0.12;
      screen.rotation.y = -angle;
      this.group.add(screen);

      const shell = new THREE.Mesh(createInwardArcGeometry(4.075, 1.14, 0.44, 12), frameMat);
      shell.position.y = 0.12;
      shell.rotation.y = -angle;
      this.group.add(shell);

      const bezel = new THREE.Mesh(createInwardArcGeometry(4.062, 1.10, 0.428, 12), trimMat);
      bezel.position.y = 0.12;
      bezel.rotation.y = -angle;
      this.group.add(bezel);
    }
  }

  private buildCentralOperatorStation(): void {
    const deskGroup = new THREE.Group();
    deskGroup.position.set(0, 0, 0);
    this.group.add(deskGroup);

    // Grounded Contact Shadows under console pedestal and operator seat
    const pedestalShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.45, 0.95),
      this.materials.contactShadowMat(0.75),
    );
    pedestalShadow.rotation.x = -Math.PI / 2;
    pedestalShadow.position.set(0, FLOOR_Y + 0.018, -0.80);
    deskGroup.add(pedestalShadow);

    const seatShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 1.15),
      this.materials.contactShadowMat(0.72),
    );
    seatShadow.rotation.x = -Math.PI / 2;
    seatShadow.position.set(0, FLOOR_Y + 0.018, 0.16);
    deskGroup.add(seatShadow);

    const buttonSideMat = this.materials.satinBlackMetal;
    const bezelMat = this.materials.brushedTitanium;

    const addDeckButton = (
      parent: THREE.Object3D,
      id: CockpitActionId,
      x: number,
      z: number,
      w: number,
      d: number,
      label: string,
      sub = "",
      holdable = false,
      bg = "#171311",
      accent: string = P.champagneGold,
    ): THREE.MeshStandardMaterial => {
      const tex = makeButtonCapTexture(label, sub, bg, accent);
      this.buttonCapTextures.push(tex);
      const topMat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.34,
        metalness: 0.25,
        emissive: 0x000000,
      });
      const btn = new THREE.Mesh(
        new THREE.BoxGeometry(w, 0.026, d),
        [buttonSideMat, buttonSideMat, topMat, buttonSideMat, buttonSideMat, buttonSideMat],
      );
      btn.position.set(x, 0.026, z);
      btn.castShadow = this.shadowsEnabled;
      btn.receiveShadow = true;
      parent.add(btn);

      const bezel = new THREE.Mesh(new THREE.BoxGeometry(w + 0.012, 0.014, d + 0.012), bezelMat);
      bezel.position.set(x, 0.016, z);
      bezel.receiveShadow = true;
      parent.add(bezel);

      this.registerTarget({
        id,
        mesh: btn,
        holdable,
        directInteractive: true,
        touchPadding: 0.014,
        baseY: 0.026,
        onVisualState: (hovered, pressed) => {
          btn.position.y = pressed ? 0.019 : 0.026;
          topMat.emissive.setHex(pressed ? 0x7a1a2d : hovered ? 0x4b3414 : 0x000000);
          topMat.emissiveIntensity = pressed ? 0.95 : hovered ? 0.65 : 0.0;
        },
      });
      return topMat;
    };

    // 1. Center Mode & System Deck — POSITIVE rotation.x tilts +Y top face TOWARD operator at (0,0,0)!
    const centerDeck = new THREE.Group();
    centerDeck.position.set(0, -0.54, -0.77);
    centerDeck.rotation.order = "YXZ";
    centerDeck.rotation.set(0.42, 0, 0);
    deskGroup.add(centerDeck);

    this.modeDriveMat = addDeckButton(centerDeck, "mode-drive", -0.165, -0.105, 0.26, 0.092, "DRIVE", "ห้องขับ");
    this.modeVeilMat = addDeckButton(centerDeck, "mode-veil", 0.165, -0.105, 0.26, 0.092, "VEIL", "ผสานมุมมอง");
    addDeckButton(centerDeck, "recenter", -0.165, 0.005, 0.26, 0.088, "RECENTER", "จัดมุมมอง");
    addDeckButton(centerDeck, "toggle-vr", 0.165, 0.005, 0.26, 0.088, "PICO VR", "เข้า/ออก VR");
    this.tourBtnMat = addDeckButton(centerDeck, "toggle-tour", -0.165, 0.115, 0.26, 0.084, "GUIDE", "ให้หุ่นสอนใช้งาน");
    this.controlsBtnMat = addDeckButton(centerDeck, "toggle-controls", 0.165, 0.115, 0.26, 0.084, "CONTROLS", "ผังปุ่ม VR");

    // 2. Left Wing: Movement D-Pad + Dedicated E-STOP Mushroom Plunger
    // Euler YXZ: ry=+0.58 faces inward toward operator; rx=+0.40 tilts top face cleanly toward operator
    const leftWing = new THREE.Group();
    leftWing.position.set(-0.62, -0.545, -0.61);
    leftWing.rotation.order = "YXZ";
    leftWing.rotation.set(0.40, 0.58, 0);
    deskGroup.add(leftWing);

    this.armStripMat = new THREE.MeshBasicMaterial({ color: 0x7ed39b });
    const armStrip = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.008, 0.014), this.armStripMat);
    armStrip.position.set(0, 0.018, -0.168);
    leftWing.add(armStrip);

    addDeckButton(leftWing, "move-fwd", -0.14, -0.065, 0.092, 0.082, "↑", "FWD", true);
    addDeckButton(leftWing, "move-left", -0.236, 0.03, 0.088, 0.082, "←", "LEFT", true);
    addDeckButton(leftWing, "move-back", -0.14, 0.03, 0.092, 0.082, "↓", "BACK", true);
    addDeckButton(leftWing, "move-right", -0.044, 0.03, 0.088, 0.082, "→", "RIGHT", true);
    addDeckButton(leftWing, "move-stop", -0.20, 0.135, 0.13, 0.075, "STOP", "หยุดปกติ", false, "#321118", P.statusWarn);
    this.speedMat = addDeckButton(leftWing, "speed-toggle", -0.055, 0.135, 0.13, 0.075, "GEAR", "50/100%");

    // Sculpted 3D Red Emergency Stop Mushroom Plunger inside Guard Collar
    const estopBase = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.090, 0.016, 28), this.materials.champagneGold);
    estopBase.position.set(0.15, 0.022, -0.01);
    leftWing.add(estopBase);

    const estopStem = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.028, 20), this.materials.brushedSteel);
    estopStem.position.set(0.15, 0.036, -0.01);
    leftWing.add(estopStem);

    this.estopCapMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.058, 0.034, 28), this.estopMat);
    this.estopCapMesh.position.set(0.15, 0.056, -0.01);
    this.estopCapMesh.castShadow = this.shadowsEnabled;
    leftWing.add(this.estopCapMesh);
    this.registerTarget({
      id: "estop",
      mesh: this.estopCapMesh,
      directInteractive: true,
      touchPadding: 0.018,
      onVisualState: (hovered, pressed) => {
        this.estopCapMesh.position.y = pressed ? 0.044 : 0.056;
        this.estopMat.emissiveIntensity = pressed ? 1.5 : hovered ? 1.15 : 0.65;
      },
    });

    const resetMat = addDeckButton(
      leftWing,
      "estop-reset",
      0.15,
      0.135,
      0.175,
      0.075,
      "RESET",
      "ปลดล็อก",
      false,
      "#361119",
      P.statusErr,
    );
    this.estopResetMesh = leftWing.children.find((c) => {
      const m = (c as THREE.Mesh).material;
      return Array.isArray(m) ? m[2] === resetMat : m === resetMat;
    }) as THREE.Mesh;

    // 3. Right Wing: Camera Tilt, Zoom & Pi ACT Light Controls
    // Euler YXZ: ry=-0.58 faces inward toward operator; rx=+0.40 tilts top face cleanly toward operator
    const rightWing = new THREE.Group();
    rightWing.position.set(0.62, -0.545, -0.61);
    rightWing.rotation.order = "YXZ";
    rightWing.rotation.set(0.40, -0.58, 0);
    deskGroup.add(rightWing);

    this.camLightLedMat = new THREE.MeshBasicMaterial({ color: 0x5c4728 });
    const camLedStrip = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.008, 0.014), this.camLightLedMat);
    camLedStrip.position.set(0, 0.018, -0.168);
    rightWing.add(camLedStrip);

    addDeckButton(rightWing, "cam-tilt-up", -0.125, -0.072, 0.17, 0.082, "TILT ↑", "เงย");
    addDeckButton(rightWing, "cam-reset", -0.125, 0.032, 0.17, 0.082, "CTR", "ศูนย์");
    addDeckButton(rightWing, "cam-tilt-down", -0.125, 0.134, 0.17, 0.082, "TILT ↓", "ก้ม");

    addDeckButton(rightWing, "cam-zoom-in", 0.125, -0.072, 0.17, 0.082, "ZOOM +", "ขยายภาพ");
    addDeckButton(rightWing, "cam-zoom-out", 0.125, 0.032, 0.17, 0.082, "ZOOM −", "มุมกว้าง");
    addDeckButton(rightWing, "cam-light", 0.125, 0.134, 0.17, 0.082, "LIGHT", "เปิด/ปิด");

    // 4. Near-Reach VR Interaction Test Pod (positive rx=+0.48 tilts toward operator!)
    const testPod = new THREE.Group();
    testPod.name = "vr-test-pod";
    testPod.position.set(0, -0.625, -0.46);
    testPod.rotation.order = "YXZ";
    testPod.rotation.set(0.48, 0, 0);
    deskGroup.add(testPod);

    const testBtnTex = makeButtonCapTexture("TEST", "RAY / TOUCH", "#201014");
    this.buttonCapTextures.push(testBtnTex);
    const testBtnTopMat = new THREE.MeshStandardMaterial({
      map: testBtnTex,
      roughness: 0.30,
      metalness: 0.30,
      emissive: 0x000000,
    });
    const testBtn = new THREE.Mesh(
      new THREE.BoxGeometry(0.102, 0.022, 0.080),
      [buttonSideMat, buttonSideMat, testBtnTopMat, buttonSideMat, buttonSideMat, buttonSideMat],
    );
    testBtn.position.set(-0.095, 0.018, 0.004);
    testBtn.geometry.computeBoundingBox();
    testPod.add(testBtn);

    const testBtnBezel = new THREE.Mesh(new THREE.BoxGeometry(0.114, 0.012, 0.092), bezelMat);
    testBtnBezel.position.set(-0.095, 0.010, 0.004);
    testPod.add(testBtnBezel);

    this.testPodLedMat = new THREE.MeshBasicMaterial({ color: VEIL_HEX.champagneGoldDim });
    const testLed = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.007, 0.010), this.testPodLedMat);
    testLed.position.set(0.062, 0.012, -0.044);
    testPod.add(testLed);

    const testReadout = new THREE.Mesh(
      new THREE.PlaneGeometry(0.178, 0.056),
      new THREE.MeshBasicMaterial({ map: this.testPodSurf.tex, toneMapped: false }),
    );
    testReadout.rotation.x = -Math.PI / 2;
    testReadout.position.set(0.062, 0.010, 0.008);
    testPod.add(testReadout);
    this.redrawTestPod();

    this.registerTarget({
      id: "vr-test",
      mesh: testBtn,
      directInteractive: true,
      touchPadding: 0.014,
      baseY: 0.018,
      onVisualState: (hovered, pressed) => {
        testBtn.position.y = pressed ? 0.012 : 0.018;
        if (pressed) {
          testBtnTopMat.emissive.setHex(0x2f7a4d);
          testBtnTopMat.emissiveIntensity = 1.0;
        } else if (hovered) {
          testBtnTopMat.emissive.setHex(0x6b4d1d);
          testBtnTopMat.emissiveIntensity = 0.75;
        } else {
          testBtnTopMat.emissive.setHex(0x000000);
          testBtnTopMat.emissiveIntensity = 0;
        }
      },
    });
  }

  setPerception(enabled: boolean): void {
    this.driveScene.visible = !enabled;
    this.embodiment.group.visible = enabled;
    if (enabled) this.embodiment.ensureModelsLoaded();
    this.onShadowDirty?.();
  }

  private buildVRHudMesh(): THREE.Mesh {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.92, 0.16),
      new THREE.MeshBasicMaterial({
        map: this.vrHudSurf.tex,
        transparent: true,
        toneMapped: false,
        depthTest: false,
      }),
    );
    mesh.renderOrder = 11;
    mesh.visible = false;
    return mesh;
  }

  private buildGuidanceOverlays(): void {
    // 1. 3D PICO 4 VR Controls Guide Board
    this.controlsGroup.position.set(0, -0.14, -1.46);
    this.controlsGroup.rotation.x = -0.12;
    this.controlsGroup.visible = false;
    this.group.add(this.controlsGroup);

    const ctrlPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1.04, 0.455),
      new THREE.MeshBasicMaterial({ map: this.controlsSurf.tex, transparent: true, toneMapped: false }),
    );
    this.controlsGroup.add(ctrlPlane);

    this.controlsCloseHit = new THREE.Mesh(
      new THREE.PlaneGeometry(0.14, 0.055),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    this.controlsCloseHit.position.set(0.415, 0.186, 0.008);
    this.controlsCloseHit.visible = false;
    this.controlsGroup.add(this.controlsCloseHit);
    this.registerTarget({ id: "controls-close", mesh: this.controlsCloseHit });

    // 2. 3D Guided Tour Card
    this.tourGroup.position.set(0, -0.18, -1.36);
    this.tourGroup.rotation.x = -0.14;
    this.tourGroup.visible = false;
    this.group.add(this.tourGroup);

    const tourPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1.06, 0.43),
      new THREE.MeshBasicMaterial({ map: this.tourSurf.tex, transparent: true, toneMapped: false }),
    );
    this.tourGroup.add(tourPlane);

    const tourButtons: Array<{ id: CockpitActionId; x: number; w: number }> = [
      { id: "tour-prev", x: -0.315, w: 0.28 },
      { id: "tour-next", x: 0.0, w: 0.36 },
      { id: "tour-exit", x: 0.345, w: 0.28 },
    ];
    for (const tb of tourButtons) {
      const hit = new THREE.Mesh(
        new THREE.PlaneGeometry(tb.w, 0.07),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      );
      hit.position.set(tb.x, -0.158, 0.008);
      hit.visible = false;
      this.tourGroup.add(hit);
      this.tourHits.push(hit);
      this.registerTarget({ id: tb.id, mesh: hit });
    }

  }

  private async loadGuideModel() {
    try {
      const { scene, animations } = await new GLTFLoader().loadAsync(`${ROOT}companion.glb`);
      if (this.ended) { disposeTree(scene); return; }
      this.setFace = companionFace(scene);
      this.companionMotion = createCompanionMotion(scene, animations);
      // Place companion on the outer right edge of the guide card so it never blocks the camera monitor.
      scene.name = "veil-companion";
      scene.scale.setScalar(.135);
      scene.position.set(.58, -.21, .04);
      scene.rotation.y = -.35;
      const companionHit = new THREE.Mesh(
        new THREE.BoxGeometry(1.75, 3.85, 1.55),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      );
      companionHit.position.set(0, 1.92, 0.05);
      scene.add(companionHit);
      this.registerTarget({ id: "companion-interact", mesh: companionHit });
      this.tourGroup.add(scene);
    } catch { /* Text guidance remains available if the model cannot load. */ }
  }

  attachVideo(video: HTMLVideoElement | null): void {
    this.videoTex?.dispose();
    this.videoTex = null;
    if (video && video.srcObject) {
      this.videoTex = new THREE.VideoTexture(video);
      this.videoTex.colorSpace = THREE.SRGBColorSpace;
      this.videoTex.minFilter = THREE.LinearFilter;
      this.videoTex.magFilter = THREE.LinearFilter;
      this.hasLiveVideo = true;
      this.mainScreenMat.map = this.videoTex;
      this.applyZoom(this.currentZoom);
    } else {
      this.hasLiveVideo = false;
      this.mainScreenMat.map = this.mainFallback.tex;
      this.mainFallback.tex.repeat.set(1, 1);
      this.mainFallback.tex.offset.set(0, 0);
    }
    this.mainScreenMat.needsUpdate = true;
    this.embodiment.attachVideo(this.videoTex, video);
  }

  private applyZoom(zoom: number): void {
    this.currentZoom = zoom;
    if (!this.videoTex) return;
    const inv = 1 / Math.max(1, zoom);
    const off = (1 - inv) / 2;
    this.videoTex.repeat.set(inv, inv);
    this.videoTex.offset.set(off, off);
  }

  get testInteraction(): { count: number; lastMethod: "none" | "ray" | "direct" | "desktop" } {
    return { count: this.testCount, lastMethod: this.lastTestMethod };
  }

  get companionAnimating(): boolean {
    return this.companionMotion?.isReacting ?? false;
  }

  pokeCompanion(): void {
    this.companionMotion?.trigger();
  }

  /** Record a harmless local VR interaction test pulse (never sends robot commands). */
  recordTestInteraction(method: "ray" | "direct" | "desktop"): void {
    this.testCount += 1;
    this.lastTestMethod = method;
    this.testPodPulse = 1.0;
    this.redrawTestPod();
  }

  private redrawTestPod(): void {
    const W = 512, H = 160;
    const g = this.testPodSurf.ctx;
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "#1E0F14");
    grad.addColorStop(1, "#100D0E");
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    roundRect(g, 6, 6, W - 12, H - 12, 12);
    g.strokeStyle = this.testCount > 0 ? P.statusOk : P.imperialGold;
    g.lineWidth = 3;
    g.stroke();
    drawCornerBrackets(g, 14, 14, W - 28, H - 28, 14, this.testCount > 0 ? P.statusOk : "rgba(201, 164, 92, 0.55)");

    g.textAlign = "left";
    g.textBaseline = "middle";
    g.fillStyle = P.imperialGold;
    g.font = `700 22px ${VEIL_FONT}`;
    g.fillText("VR TEST POD · SAFE", 28, 42);

    g.fillStyle = this.testCount > 0 ? P.statusOk : P.warmIvory;
    g.font = `700 32px ${VEIL_FONT}`;
    const label = this.lastTestMethod === "none"
      ? "READY · NO MOTION"
      : `${this.lastTestMethod.toUpperCase()} HIT #${this.testCount}`;
    g.fillText(label, 28, 92);

    g.fillStyle = P.mutedIvory;
    g.font = `500 18px ${VEIL_FONT}`;
    g.fillText("Zero robot commands sent", 28, 132);
    this.testPodSurf.tex.needsUpdate = true;
  }

  update(
    dt: number,
    snap: CockpitSnapshot,
    state: AppState,
    robotName: string,
    wireLines: string[],
    hoveredId: CockpitActionId | null,
    opts: {
      showControls: boolean;
      tourStop: TourStop | null;
      tourIndex: number;
      tourTotal: number;
      aspect: number;
      xrDiag: XRControllerDiag;
    },
  ): void {
    if (this.testPodPulse > 0) {
      this.testPodPulse = Math.max(0, this.testPodPulse - dt * 1.4);
      this.testPodLedMat.color.setHex(this.testPodPulse > 0.15 ? 0x7ed39b : VEIL_HEX.champagneGoldDim);
    }

    if (snap.displayZoom !== this.currentZoom) {
      this.applyZoom(snap.displayZoom);
    }

    // Physical button status lighting
    this.modeDriveMat.emissive.setHex(snap.mode === "DRIVE" ? 0x6b1528 : 0x000000);
    this.modeDriveMat.emissiveIntensity = snap.mode === "DRIVE" ? 0.72 : 0;
    this.modeVeilMat.emissive.setHex(snap.mode === "VEIL" ? 0x6b1528 : 0x000000);
    this.modeVeilMat.emissiveIntensity = snap.mode === "VEIL" ? 0.78 : 0;
    this.speedMat.emissive.setHex(snap.speedMode === 2 ? 0x6b4d18 : 0x000000);
    this.speedMat.emissiveIntensity = snap.speedMode === 2 ? 0.65 : 0;
    this.tourBtnMat.emissive.setHex(opts.tourStop ? 0x6b4d18 : 0x000000);
    this.tourBtnMat.emissiveIntensity = opts.tourStop ? 0.75 : 0;
    this.controlsBtnMat.emissive.setHex(opts.showControls ? 0x6b4d18 : 0x000000);
    this.controlsBtnMat.emissiveIntensity = opts.showControls ? 0.75 : 0;
    this.camLightLedMat.color.setHex(snap.lightOn ? 0xe8d6ae : 0x5c4728);

    // Controls guide & Tour visibility + zero overlap positioning
    this.controlsGroup.visible = opts.showControls;
    this.controlsCloseHit.visible = opts.showControls;

    const advice = companionAdvice(snap, state, !!this.videoTex?.image?.videoWidth);
    const urgent = advice.mood === "alert" || !snap.connected || snap.xrTrackingState === "lost";
    const lesson = urgent ? null : opts.tourStop;
    const tk = [advice.title, advice.text, lesson?.id, hoveredId].join("|");
    if (tk !== this.lastTourKey) {
      this.lastTourKey = tk;
      drawTourCard(this.tourSurf.ctx, lesson ?? { id: "status", title: advice.title, text: advice.text },
        lesson ? opts.tourIndex : -1, opts.tourTotal, hoveredId, urgent);
      this.tourSurf.tex.needsUpdate = true;
    }
    this.tourGroup.visible = true;
    for (const hit of this.tourHits) {
      const id = hit.userData.cockpitAction;
      hit.visible = !urgent && (lesson !== null || id === "tour-next");
    }
    // Keep the companion and guide card clear of the center camera monitor across DRIVE, VEIL, mobile, and VR.
    const narrow = !snap.xrPresenting && opts.aspect < 1.15;
    const veil = snap.mode === "VEIL";
    const companion = this.tourGroup.getObjectByName("veil-companion");
    if (narrow) {
      if (veil) {
        if (companion) { companion.scale.setScalar(.135); companion.position.set(.58, -.21, .04); }
        this.tourGroup.scale.setScalar(.44);
        this.tourGroup.position.set(.10, 1.01, -1.56);
        this.tourGroup.rotation.set(.16, -.08, 0);
      } else {
        if (companion) { companion.scale.setScalar(.135); companion.position.set(.58, -.21, .04); }
        this.tourGroup.scale.setScalar(.21);
        this.tourGroup.position.set(-.03, -.39, -.66);
        this.tourGroup.rotation.set(-.22, -.06, 0);
      }
    } else if (snap.xrPresenting) {
      if (companion) { companion.scale.setScalar(.135); companion.position.set(.58, -.21, .04); }
      this.tourGroup.scale.setScalar(.60);
      this.tourGroup.position.set(1.16, -.34, -1.44);
      this.tourGroup.rotation.set(-.06, -.46, 0);
    } else if (veil) {
      if (companion) { companion.scale.setScalar(.12); companion.position.set(.30, .22, .04); }
      this.tourGroup.scale.setScalar(.245);
      this.tourGroup.position.set(-.185, -.62, -1.04);
      this.tourGroup.rotation.set(-.08, .04, 0);
    } else {
      if (companion) { companion.scale.setScalar(.135); companion.position.set(.58, -.21, .04); }
      const sideX = .90 + Math.min(.22, Math.max(0, (opts.aspect - 1.25) * .32));
      this.tourGroup.scale.setScalar(.46);
      this.tourGroup.position.set(sideX, -.51, -1.48);
      this.tourGroup.rotation.set(-.08, -.32, 0);
    }
    const baseMood = lesson ? "curious" : advice.mood;
    this.companionMotion?.setHovered(hoveredId === "companion-interact");
    this.setFace?.(this.companionMotion ? this.companionMotion.resolveMood(baseMood) : baseMood);
    this.companionMotion?.update(dt, this.reducedMotion.matches);

    this.vrHudMesh.visible = snap.xrPresenting && !this.embodiment.group.visible;

    if (snap.estopLatched) {
      this.armStripMat.color.setHex(0xe06d61);
      this.estopMat.emissive.setHex(0xa51e32);
      this.estopMat.emissiveIntensity = 1.35;
      this.estopResetMesh.visible = true;
    } else {
      this.armStripMat.color.setHex(snap.driveArmed ? 0x7ed39b : snap.connected ? 0xc9a45c : 0x765a34);
      this.estopMat.emissive.setHex(0x3a0811);
      this.estopResetMesh.visible = false;
    }

    if (this.embodiment.group.visible && !opts.showControls) {
      this.lastDrawnMode = snap.mode;
      return;
    }

    // Bypass 120ms draw throttle on immediate mode transition so zero stale frames appear
    const modeChanged = snap.mode !== this.lastDrawnMode;
    this.lastDrawnMode = snap.mode;
    const now = performance.now();
    if (!modeChanged && now - this.lastDrawAt < 120) return;
    this.lastDrawAt = now;

    if (!this.hasLiveVideo) {
      const mk = `${snap.robotSource}|${state.video.state}|${state.video.error ?? ""}|${snap.estopLatched}|${snap.mode}|${snap.runtime}|${snap.speedMode}|${snap.manualCamera.pitch}`;
      if (mk !== this.lastMainFallbackKey) {
        this.lastMainFallbackKey = mk;
        drawMainFallback(this.mainFallback.ctx, snap, state.video);
        this.mainFallback.tex.needsUpdate = true;
      }
    }

    const hk = `${snap.mode}|${snap.connected}|${snap.robotSource}|${snap.runtimeLabel}|${snap.batteryV ?? ""}|${snap.fps}|${robotName}`;
    if (hk !== this.lastHeaderKey) {
      this.lastHeaderKey = hk;
      drawHeaderBanner(this.headerSurf.ctx, snap, robotName);
      this.headerSurf.tex.needsUpdate = true;
    }

    const lk = `${snap.connected}|${snap.robotSource}|${snap.batteryV}|${state.video.state}|${snap.panTiltLabel}|${snap.ackSeq}|${snap.sentSeq}|${state.health.state}|${state.health.tempC}|${snap.driveArmed}|${snap.estopLatched}`;
    if (lk !== this.lastLeftKey) {
      this.lastLeftKey = lk;
      drawLeftStatusDisplay(this.leftSurf.ctx, snap, state, robotName);
      this.leftSurf.tex.needsUpdate = true;
    }

    const rk = `${snap.mode}|${snap.driveArmed}|${snap.headPose.yaw.toFixed(1)}|${snap.headPose.pitch.toFixed(1)}|${snap.displayZoom}|${snap.lightOn}|${snap.panTiltLabel}`;
    if (rk !== this.lastRightKey) {
      this.lastRightKey = rk;
      drawRightCameraDisplay(this.rightSurf.ctx, snap);
      this.rightSurf.tex.needsUpdate = true;
    }

    const sk = `${snap.speedMode}|${snap.estopLatched}|${snap.mode}|${wireLines.slice(-7).join("|")}`;
    if (sk !== this.lastSideKey) {
      this.lastSideKey = sk;
      drawSideWallDisplay(this.sideLeftSurf.ctx, "left", snap, wireLines);
      this.sideLeftSurf.tex.needsUpdate = true;
      drawSideWallDisplay(this.sideRightSurf.ctx, "right", snap, wireLines);
      this.sideRightSurf.tex.needsUpdate = true;
    }

    if (opts.showControls) {
      const ck = `${snap.mode}|${snap.speedMode}|${snap.estopLatched}|${snap.xrPresenting}|${opts.xrDiag.gripHeld}|${opts.xrDiag.left.trigger}|${opts.xrDiag.left.btnPrimary}|${opts.xrDiag.left.btnSecondary}|${opts.xrDiag.right.trigger}|${opts.xrDiag.right.btnPrimary}|${opts.xrDiag.right.btnSecondary}|${opts.xrDiag.left.grip}|${opts.xrDiag.right.grip}|${opts.xrDiag.left.stickX.toFixed(1)},${opts.xrDiag.left.stickY.toFixed(1)}|${opts.xrDiag.right.stickX.toFixed(1)},${opts.xrDiag.right.stickY.toFixed(1)}|${hoveredId ?? ""}`;
      if (ck !== this.lastControlsKey) {
        this.lastControlsKey = ck;
        drawVRControlsGuide(this.controlsSurf.ctx, snap, opts.xrDiag, hoveredId);
        this.controlsSurf.tex.needsUpdate = true;
      }
    }

    if (snap.xrPresenting) {
      const vk = `${snap.mode}|${snap.driveArmed}|${snap.estopLatched}|${opts.xrDiag.gripHeld}|${snap.speedMode}|${snap.batteryV ?? ""}|${snap.fps}|${snap.connected}`;
      if (vk !== this.lastVrHudKey) {
        this.lastVrHudKey = vk;
        drawInVRHud(this.vrHudSurf.ctx, snap, opts.xrDiag);
        this.vrHudSurf.tex.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    this.ended = true;
    this.companionMotion?.dispose();
    this.embodiment.dispose();
    this.videoTex?.dispose();
    this.videoTex = null;
    for (const surf of [
      this.mainFallback,
      this.headerSurf,
      this.leftSurf,
      this.rightSurf,
      this.sideLeftSurf,
      this.sideRightSurf,
      this.controlsSurf,
      this.tourSurf,
      this.vrHudSurf,
      this.testPodSurf,
    ]) {
      surf.tex.dispose();
    }
    for (const tex of this.buttonCapTextures) tex.dispose();
    this.buttonCapTextures = [];
    this.materials.dispose();
  }
}
