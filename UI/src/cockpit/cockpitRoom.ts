/**
 * VEIL 3D Fixed Cockpit Architecture.
 *
 * Built entirely from Three.js geometry, PBR materials, warm indirect lighting,
 * and dynamic CanvasTextures — no skybox photos, no external CDN assets.
 * Origin (0, 0, 0) is the seated operator's eye level looking toward -Z.
 */
import * as THREE from "three";
import type { AppState } from "../app/store";
import { VEIL_HEX, VEIL_FONT, VEIL_PALETTE as P, drawVeilSeal, roundRect } from "./palette";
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
  | "tour-exit";

export interface InteractiveTarget {
  id: CockpitActionId;
  mesh: THREE.Mesh;
  holdable?: boolean;
  baseY?: number;
  onVisualState?: (hovered: boolean, pressed: boolean) => void;
}

const FLOOR_Y = -1.25;
const CEIL_Y = 2.35;
const ROOM_R = 5.0;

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

function makeFloorTexture(): THREE.CanvasTexture {
  const S = 1024;
  const { ctx: g, tex } = makeCanvasSurface(S, S);
  const cx = S / 2;
  const grad = g.createRadialGradient(cx, cx, 40, cx, cx, cx);
  grad.addColorStop(0, "#1D110F");
  grad.addColorStop(0.5, "#110A09");
  grad.addColorStop(1, "#080504");
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);

  // Subtle marble veining
  g.strokeStyle = "rgba(213, 168, 94, 0.045)";
  g.lineWidth = 2;
  for (let i = 0; i < 24; i++) {
    g.beginPath();
    const a = (i / 24) * Math.PI * 2;
    g.moveTo(cx + Math.cos(a) * 90, cx + Math.sin(a) * 90);
    g.quadraticCurveTo(
      cx + Math.cos(a + 0.35) * 280,
      cx + Math.sin(a + 0.35) * 280,
      cx + Math.cos(a - 0.15) * 490,
      cx + Math.sin(a - 0.15) * 490,
    );
    g.stroke();
  }

  // Concentric champagne gold inlay rings
  for (const [r, alpha, width] of [
    [0.24, 0.45, 3],
    [0.44, 0.32, 2.5],
    [0.46, 0.16, 1.5],
    [0.74, 0.28, 2.5],
    [0.92, 0.22, 2],
  ] as const) {
    g.beginPath();
    g.arc(cx, cx, cx * r, 0, Math.PI * 2);
    g.strokeStyle = `rgba(213, 168, 94, ${alpha})`;
    g.lineWidth = width;
    g.stroke();
  }

  // Radial architectural ticks
  g.strokeStyle = "rgba(213, 168, 94, 0.18)";
  g.lineWidth = 2;
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * cx * 0.44, cx + Math.sin(a) * cx * 0.44);
    g.lineTo(cx + Math.cos(a) * cx * 0.46, cx + Math.sin(a) * cx * 0.46);
    g.stroke();
  }

  drawVeilSeal(g, cx, cx - 180, 38);
  return tex;
}

function makeButtonCapTexture(label: string, sub = "", bg = "#211210", border = P.champagneGold): THREE.CanvasTexture {
  const { ctx: g, tex } = makeCanvasSurface(256, 160);
  g.fillStyle = bg;
  g.fillRect(0, 0, 256, 160);
  roundRect(g, 8, 8, 240, 144, 18);
  g.strokeStyle = border;
  g.lineWidth = 4;
  g.stroke();
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = P.warmIvory;
  g.font = `700 ${sub ? 38 : 44}px ${VEIL_FONT}`;
  g.fillText(label, 128, sub ? 62 : 80);
  if (sub) {
    g.fillStyle = P.champagneGold;
    g.font = `600 22px ${VEIL_FONT}`;
    g.fillText(sub, 128, 112);
  }
  return tex;
}

export class CockpitRoom {
  readonly group = new THREE.Group();
  readonly targets: InteractiveTarget[] = [];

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

  private gyroGroup = new THREE.Group();
  private wallCamera = new THREE.Group();
  private mainDisplayPivot = new THREE.Group();
  private fixedCameraMat: THREE.MeshBasicMaterial;
  private fixedCamera: THREE.Mesh;
  private inverseRoomRotation = new THREE.Quaternion();
  private tmpVec = new THREE.Vector3();
  private controlsGroup = new THREE.Group();
  private controlsCloseHit!: THREE.Mesh;
  private tourGroup = new THREE.Group();
  private tourHits: THREE.Mesh[] = [];
  private beaconGroup = new THREE.Group();
  private beaconRing!: THREE.Mesh;
  private beaconPointer = new THREE.Group();
  readonly vrHudMesh: THREE.Mesh;
  private estopMat: THREE.MeshStandardMaterial;
  private estopCapMesh!: THREE.Mesh;
  private modeDriveMat!: THREE.MeshStandardMaterial;
  private modeVeilMat!: THREE.MeshStandardMaterial;
  private speedMat!: THREE.MeshStandardMaterial;
  private tourBtnMat!: THREE.MeshStandardMaterial;
  private controlsBtnMat!: THREE.MeshStandardMaterial;
  private armStripMat!: THREE.MeshBasicMaterial;
  private estopResetMesh!: THREE.Mesh;

  private lastHeaderKey = "";
  private lastLeftKey = "";
  private lastRightKey = "";
  private lastSideKey = "";
  private lastMainFallbackKey = "";
  private lastControlsKey = "";
  private lastTourKey = "";
  private lastVrHudKey = "";
  private lastDrawAt = 0;

  constructor() {
    this.group.name = "veil-cockpit-room";
    this.mainFallback = makeCanvasSurface(1280, 640);
    this.mainScreenMat = new THREE.MeshBasicMaterial({
      map: this.mainFallback.tex,
      toneMapped: false,
    });
    this.fixedCameraMat = new THREE.MeshBasicMaterial({
      map: this.mainFallback.tex,
      toneMapped: false,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.fixedCamera = new THREE.Mesh(new THREE.PlaneGeometry(2.04, 1.1475), this.fixedCameraMat);
    this.fixedCamera.name = "veil-fixed-camera";
    this.fixedCamera.position.z = -1.55;
    this.fixedCamera.renderOrder = 10;
    this.mainDisplayPivot.visible = false;
    this.mainDisplayPivot.add(this.fixedCamera);
    this.group.add(this.mainDisplayPivot);
    this.estopMat = new THREE.MeshStandardMaterial({
      color: VEIL_HEX.bloodRed,
      emissive: 0x3b0b08,
      emissiveIntensity: 0.7,
      roughness: 0.35,
      metalness: 0.2,
    });

    this.buildLighting();
    this.buildArchitecture();
    this.buildMainDisplays();
    this.buildSideWallDisplays();
    this.buildCentralOperatorStation();
    this.buildSeatedReference();
    this.vrHudMesh = this.buildVRHudMesh();
    this.buildGuidanceOverlays();
  }

  private registerTarget(target: InteractiveTarget): void {
    target.mesh.userData.cockpitAction = target.id;
    target.mesh.userData.holdable = !!target.holdable;
    this.targets.push(target);
  }

  private buildLighting(): void {
    // Warm architectural atmosphere without expensive shadow maps (VR FPS friendly)
    const hemi = new THREE.HemisphereLight(0xf3d4a0, 0x240e0b, 0.85);
    this.group.add(hemi);

    const key = new THREE.DirectionalLight(0xffdfb0, 0.9);
    key.position.set(0, 2.2, 1.4);
    this.group.add(key);

    const warmDesk = new THREE.PointLight(0xd5a85e, 1.8, 4.5, 1.6);
    warmDesk.position.set(0, 0.25, -0.75);
    this.group.add(warmDesk);

    const burgundyFillL = new THREE.PointLight(0xa33226, 2.2, 7.5, 1.5);
    burgundyFillL.position.set(-3.2, 0.8, -1.6);
    this.group.add(burgundyFillL);

    const burgundyFillR = new THREE.PointLight(0xa33226, 2.2, 7.5, 1.5);
    burgundyFillR.position.set(3.2, 0.8, -1.6);
    this.group.add(burgundyFillR);
  }

  private buildArchitecture(): void {
    const obsidianMat = new THREE.MeshStandardMaterial({
      color: VEIL_HEX.obsidianBlack,
      roughness: 0.38,
      metalness: 0.55,
    });
    const burgundyMat = new THREE.MeshStandardMaterial({
      color: VEIL_HEX.darkBurgundy,
      roughness: 0.65,
      metalness: 0.15,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: VEIL_HEX.champagneGold,
      roughness: 0.28,
      metalness: 0.82,
      emissive: 0x3b2a10,
      emissiveIntensity: 0.25,
    });
    const warmRimMat = new THREE.MeshBasicMaterial({ color: 0xd5a85e });
    const redGlowMat = new THREE.MeshBasicMaterial({ color: 0x992e24 });

    // 1. Dark Reflective Floor
    const floorMat = new THREE.MeshStandardMaterial({
      map: makeFloorTexture(),
      roughness: 0.22,
      metalness: 0.5,
      envMapIntensity: 0.85,
    });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(ROOM_R + 0.3, 64), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = FLOOR_Y;
    this.group.add(floor);

    // Recessed gold floor ring
    const floorRing = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.015, 8, 72), goldMat);
    floorRing.rotation.x = Math.PI / 2;
    floorRing.position.y = FLOOR_Y + 0.006;
    this.group.add(floorRing);

    // 2. Architectural Ceiling
    const ceil = new THREE.Mesh(
      new THREE.CircleGeometry(ROOM_R + 0.3, 64),
      new THREE.MeshStandardMaterial({ color: 0x0b0706, roughness: 0.7, metalness: 0.3 }),
    );
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = CEIL_Y;
    this.group.add(ceil);

    for (const r of [1.15, 2.35, 3.65, 4.75]) {
      const cove = new THREE.Mesh(new THREE.TorusGeometry(r, 0.022, 8, 72), goldMat);
      cove.rotation.x = Math.PI / 2;
      cove.position.y = CEIL_Y - 0.04;
      this.group.add(cove);
    }

    // Overhead VEIL seal medallion
    const { ctx: mg, tex: mTex } = makeCanvasSurface(512, 512);
    mg.fillStyle = "#120A09";
    mg.fillRect(0, 0, 512, 512);
    drawVeilSeal(mg, 256, 256, 130);
    const ceilMedallion = new THREE.Mesh(
      new THREE.CircleGeometry(0.95, 32),
      new THREE.MeshBasicMaterial({ map: mTex, toneMapped: false }),
    );
    ceilMedallion.rotation.x = Math.PI / 2;
    ceilMedallion.position.set(0, CEIL_Y - 0.02, -0.5);
    this.group.add(ceilMedallion);

    // 3. Curved Architectural Wall Enclosure & Fluted Pilasters
    const outerWall = new THREE.Mesh(
      new THREE.CylinderGeometry(ROOM_R, ROOM_R, CEIL_Y - FLOOR_Y, 48, 1, true),
      new THREE.MeshStandardMaterial({
        color: 0x160b09,
        roughness: 0.75,
        metalness: 0.2,
        side: THREE.BackSide,
      }),
    );
    outerWall.position.y = (FLOOR_Y + CEIL_Y) / 2;
    this.group.add(outerWall);

    // 12 architectural burgundy wall bays + gold pilasters around 360°
    const pilasterGeo = new THREE.BoxGeometry(0.14, CEIL_Y - FLOOR_Y, 0.22);
    const goldStripGeo = new THREE.BoxGeometry(0.025, CEIL_Y - FLOOR_Y - 0.2, 0.03);
    const bayGeo = new THREE.BoxGeometry(1.75, 2.55, 0.08);
    const crestSurf = makeCanvasSurface(256, 256);
    crestSurf.ctx.fillStyle = "#301612";
    crestSurf.ctx.fillRect(0, 0, 256, 256);
    drawVeilSeal(crestSurf.ctx, 128, 128, 66);

    const N = 12;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      const px = Math.sin(a) * (ROOM_R - 0.12);
      const pz = -Math.cos(a) * (ROOM_R - 0.12);

      const pilaster = new THREE.Mesh(pilasterGeo, obsidianMat);
      pilaster.position.set(px, (FLOOR_Y + CEIL_Y) / 2, pz);
      pilaster.rotation.y = -a;
      this.group.add(pilaster);

      const strip = new THREE.Mesh(goldStripGeo, goldMat);
      strip.position.set(
        Math.sin(a) * (ROOM_R - 0.23),
        (FLOOR_Y + CEIL_Y) / 2,
        -Math.cos(a) * (ROOM_R - 0.23),
      );
      strip.rotation.y = -a;
      this.group.add(strip);

      // Place burgundy alcoves on the rear & outer flank bays (avoiding front screen arc)
      const bayA = ((i + 0.5) / N) * Math.PI * 2;
      const relFront = Math.abs(Math.atan2(Math.sin(bayA), Math.cos(bayA)));
      if (relFront > 1.1) {
        const bx = Math.sin(bayA) * (ROOM_R - 0.08);
        const bz = -Math.cos(bayA) * (ROOM_R - 0.08);
        const bay = new THREE.Mesh(bayGeo, burgundyMat);
        bay.position.set(bx, 0.2, bz);
        bay.rotation.y = -bayA;
        this.group.add(bay);

        const trimTop = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.04, 0.1), goldMat);
        trimTop.position.set(bx, 1.48, bz);
        trimTop.rotation.y = -bayA;
        this.group.add(trimTop);

        const glowTop = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.025, 0.04), redGlowMat);
        glowTop.position.set(
          Math.sin(bayA) * (ROOM_R - 0.14),
          1.43,
          -Math.cos(bayA) * (ROOM_R - 0.14),
        );
        glowTop.rotation.y = -bayA;
        this.group.add(glowTop);

        // VEIL diamond crest on rear alcoves
        const crest = new THREE.Mesh(
          new THREE.PlaneGeometry(0.55, 0.55),
          new THREE.MeshBasicMaterial({ map: crestSurf.tex, toneMapped: false }),
        );
        crest.position.set(
          Math.sin(bayA) * (ROOM_R - 0.14),
          0.35,
          -Math.cos(bayA) * (ROOM_R - 0.14),
        );
        crest.rotation.y = -bayA;
        this.group.add(crest);
      }
    }

    // Subtle warm perimeter skirting ring
    const skirt = new THREE.Mesh(new THREE.TorusGeometry(ROOM_R - 0.18, 0.014, 6, 72), warmRimMat);
    skirt.rotation.x = Math.PI / 2;
    skirt.position.y = FLOOR_Y + 0.05;
    this.group.add(skirt);
  }

  private buildMainDisplays(): void {
    const goldMat = new THREE.MeshStandardMaterial({
      color: VEIL_HEX.champagneGold,
      roughness: 0.25,
      metalness: 0.85,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: VEIL_HEX.obsidianBlack,
      roughness: 0.32,
      metalness: 0.65,
    });
    const redBarMat = new THREE.MeshBasicMaterial({ color: 0xa03227 });

    // 1. Main Panoramic Robot Display (curved 3.55m radius, 64° arc)
    // Docked on the front wall in DRIVE and attached to the viewer in VR VEIL.
    const mainR = 3.55;
    const mainH = 1.92;
    const mainArc = 1.12;
    const mainY = 0.15;

    const mainScreen = new THREE.Mesh(
      createInwardArcGeometry(mainR, mainH, mainArc, 36),
      this.mainScreenMat,
    );
    mainScreen.position.y = mainY;
    this.wallCamera.add(mainScreen);
    this.group.add(this.wallCamera);

    // Architectural wall bay & trim remain fixed on the front wall
    const backShell = new THREE.Mesh(
      createInwardArcGeometry(mainR + 0.05, mainH + 0.12, mainArc + 0.04, 36),
      frameMat,
    );
    backShell.position.y = mainY;
    this.wallCamera.add(backShell);

    for (const dy of [mainH / 2 + 0.05, -mainH / 2 - 0.05]) {
      const trim = new THREE.Mesh(createInwardArcGeometry(mainR - 0.01, 0.035, mainArc + 0.04, 36), goldMat);
      trim.position.y = mainY + dy;
      this.wallCamera.add(trim);
    }
    const topGlow = new THREE.Mesh(createInwardArcGeometry(mainR - 0.02, 0.02, mainArc, 36), redBarMat);
    topGlow.position.y = mainY + mainH / 2 + 0.085;
    this.wallCamera.add(topGlow);

    // 2. Overhead Architectural Header (curved fascia above panoramic screen)
    const headerGeo = createInwardArcGeometry(3.38, 0.50, 0.98, 28);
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

    // 3. Left Robot Status Display
    const wingY = 0.08;
    const wingArc = 0.45;
    const leftAngle = -0.78; // left of -Z

    const leftScreen = new THREE.Mesh(
      createInwardArcGeometry(3.25, 1.18, wingArc, 16),
      new THREE.MeshBasicMaterial({ map: this.leftSurf.tex, transparent: true, toneMapped: false }),
    );
    // Position directly in world arc instead of nested offset
    leftScreen.position.y = wingY;
    leftScreen.rotation.y = -leftAngle;
    this.group.add(leftScreen);

    const leftRim = new THREE.Mesh(createInwardArcGeometry(3.27, 1.23, wingArc + 0.015, 16), goldMat);
    leftRim.position.y = wingY;
    leftRim.rotation.y = -leftAngle;
    this.group.add(leftRim);

    // 4. Right Camera Control Display
    const rightAngle = 0.78; // right of -Z
    const rightScreen = new THREE.Mesh(
      createInwardArcGeometry(3.25, 1.18, wingArc, 16),
      new THREE.MeshBasicMaterial({ map: this.rightSurf.tex, transparent: true, toneMapped: false }),
    );
    rightScreen.position.y = wingY;
    rightScreen.rotation.y = -rightAngle;
    this.group.add(rightScreen);

    const rightRim = new THREE.Mesh(createInwardArcGeometry(3.27, 1.23, wingArc + 0.015, 16), goldMat);
    rightRim.position.y = wingY;
    rightRim.rotation.y = -rightAngle;
    this.group.add(rightRim);


  }

  private buildSideWallDisplays(): void {
    const goldMat = new THREE.MeshStandardMaterial({
      color: VEIL_HEX.champagneGold,
      roughness: 0.3,
      metalness: 0.8,
    });
    for (const [, angle, surf] of [
      ["left", -1.55, this.sideLeftSurf],
      ["right", 1.55, this.sideRightSurf],
    ] as const) {
      const screen = new THREE.Mesh(
        createInwardArcGeometry(4.05, 1.08, 0.42, 12),
        new THREE.MeshBasicMaterial({ map: surf.tex, transparent: true, toneMapped: false }),
      );
      screen.position.y = 0.14;
      screen.rotation.y = -angle;
      this.group.add(screen);

      const trim = new THREE.Mesh(createInwardArcGeometry(4.07, 1.12, 0.435, 12), goldMat);
      trim.position.y = 0.14;
      trim.rotation.y = -angle;
      this.group.add(trim);
    }
  }

  private buildCentralOperatorStation(): void {
    const deskGroup = new THREE.Group();
    deskGroup.position.set(0, 0, 0);
    this.group.add(deskGroup);

    const chassisMat = new THREE.MeshStandardMaterial({
      color: 0x160d0b,
      roughness: 0.36,
      metalness: 0.6,
    });
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0x201210,
      roughness: 0.45,
      metalness: 0.45,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: VEIL_HEX.champagneGold,
      roughness: 0.25,
      metalness: 0.85,
    });

    // Pedestal base curved under operator desk
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.08, 0.56, 28, 1, false, Math.PI - 0.9, 1.8),
      chassisMat,
    );
    pedestal.position.set(0, FLOOR_Y + 0.28, -0.05);
    deskGroup.add(pedestal);

    // Center Console Deck (directly ahead, reachable at z=-0.94, y=-0.56)
    const centerDeck = new THREE.Group();
    centerDeck.position.set(0, -0.56, -0.94);
    centerDeck.rotation.x = -0.34;
    deskGroup.add(centerDeck);

    const centerSlab = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.54), deckMat);
    const centerBorder = new THREE.Mesh(new THREE.BoxGeometry(0.70, 0.04, 0.56), goldMat);
    centerBorder.position.y = -0.015;
    centerDeck.add(centerSlab, centerBorder);

    // Architectural Gyroscope / Telemetry Centerpiece on the front edge of center desk
    this.gyroGroup.position.set(0, 0.11, -0.19);
    centerDeck.add(this.gyroGroup);
    const ringMat = new THREE.MeshBasicMaterial({ color: VEIL_HEX.champagneGold, transparent: true, opacity: 0.72 });
    const innerRingMat = new THREE.MeshBasicMaterial({ color: 0xf0cb88, transparent: true, opacity: 0.5 });
    const g1 = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.004, 6, 36), ringMat);
    const g2 = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.0035, 6, 32), innerRingMat);
    g2.rotation.x = Math.PI / 3;
    const gCore = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.032, 0),
      new THREE.MeshBasicMaterial({ color: VEIL_HEX.champagneGold, wireframe: true }),
    );
    this.gyroGroup.add(g1, g2, gCore);

    // Center Console Buttons: DRIVE, VEIL, RECENTER, VR TOGGLE
    const buttonSideMat = new THREE.MeshStandardMaterial({
      color: 0x140b09,
      roughness: 0.45,
      metalness: 0.5,
    });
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
      bg = "#1D100E",
    ): THREE.MeshStandardMaterial => {
      const tex = makeButtonCapTexture(label, sub, bg);
      const topMat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.35,
        metalness: 0.3,
        emissive: 0x000000,
      });
      const btn = new THREE.Mesh(
        new THREE.BoxGeometry(w, 0.028, d),
        [buttonSideMat, buttonSideMat, topMat, buttonSideMat, buttonSideMat, buttonSideMat],
      );
      btn.position.set(x, 0.044, z);
      parent.add(btn);

      const bezel = new THREE.Mesh(new THREE.BoxGeometry(w + 0.014, 0.016, d + 0.014), goldMat);
      bezel.position.set(x, 0.034, z);
      parent.add(bezel);

      this.registerTarget({
        id,
        mesh: btn,
        holdable,
        baseY: 0.044,
        onVisualState: (hovered, pressed) => {
          btn.position.y = pressed ? 0.036 : 0.044;
          topMat.emissive.setHex(pressed ? 0x6b4d1d : hovered ? 0x3b2a10 : 0x000000);
          topMat.emissiveIntensity = pressed ? 0.9 : hovered ? 0.6 : 0.0;
        },
      });
      return topMat;
    };

    this.modeDriveMat = addDeckButton(centerDeck, "mode-drive", -0.17, -0.01, 0.24, 0.095, "DRIVE", "ห้องขับ");
    this.modeVeilMat = addDeckButton(centerDeck, "mode-veil", 0.17, -0.01, 0.24, 0.095, "VEIL", "ผสานมุมมอง");
    addDeckButton(centerDeck, "recenter", -0.17, 0.105, 0.24, 0.085, "RECENTER", "จัดมุมมอง");
    addDeckButton(centerDeck, "toggle-vr", 0.17, 0.105, 0.24, 0.085, "PICO VR", "เข้า/ออก VR");
    this.tourBtnMat = addDeckButton(centerDeck, "toggle-tour", -0.17, 0.21, 0.24, 0.078, "TOUR", "พาทัวร์ห้อง");
    this.controlsBtnMat = addDeckButton(centerDeck, "toggle-controls", 0.17, 0.21, 0.24, 0.078, "CONTROLS", "ผังปุ่ม VR");

    // Left Wing: Physical Movement Console + Dedicated Red Emergency Stop
    const leftWing = new THREE.Group();
    leftWing.position.set(-0.70, -0.55, -0.66);
    leftWing.rotation.y = 0.56;
    leftWing.rotation.x = -0.34;
    deskGroup.add(leftWing);

    const leftSlab = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.06, 0.44), deckMat);
    const leftTrim = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.04, 0.46), goldMat);
    leftTrim.position.y = -0.015;
    leftWing.add(leftSlab, leftTrim);

    // Status LED strip on left wing
    this.armStripMat = new THREE.MeshBasicMaterial({ color: 0x7ed39b });
    const armStrip = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.012, 0.018), this.armStripMat);
    armStrip.position.set(0, 0.036, -0.18);
    leftWing.add(armStrip);

    // Physical Movement D-Pad (Hold to move!) + Normal STOP + Gear
    addDeckButton(leftWing, "move-fwd", -0.14, -0.06, 0.10, 0.085, "↑", "FWD", true);
    addDeckButton(leftWing, "move-left", -0.24, 0.04, 0.09, 0.085, "←", "LEFT", true);
    addDeckButton(leftWing, "move-back", -0.14, 0.04, 0.10, 0.085, "↓", "BACK", true);
    addDeckButton(leftWing, "move-right", -0.04, 0.04, 0.09, 0.085, "→", "RIGHT", true);
    addDeckButton(leftWing, "move-stop", -0.21, 0.15, 0.14, 0.075, "STOP", "หยุดปกติ", false, "#2B1914");
    this.speedMat = addDeckButton(leftWing, "speed-toggle", -0.06, 0.15, 0.14, 0.075, "GEAR", "50/100%");

    // Dedicated Red Emergency Stop Control (3D Mushroom Button + Gold Guard)
    const estopWell = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.096, 0.022, 24), goldMat);
    estopWell.position.set(0.16, 0.038, 0.01);
    leftWing.add(estopWell);

    this.estopCapMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.064, 0.042, 24), this.estopMat);
    this.estopCapMesh.position.set(0.16, 0.065, 0.01);
    leftWing.add(this.estopCapMesh);
    this.registerTarget({
      id: "estop",
      mesh: this.estopCapMesh,
      onVisualState: (hovered, pressed) => {
        this.estopCapMesh.position.y = pressed ? 0.052 : 0.065;
        this.estopMat.emissiveIntensity = pressed ? 1.5 : hovered ? 1.15 : 0.65;
      },
    });

    // Reset E-STOP key directly below E-STOP plunger
    const resetMat = addDeckButton(leftWing, "estop-reset", 0.16, 0.15, 0.18, 0.075, "RESET", "ปลดล็อก", false, "#2B110E");
    this.estopResetMesh = leftWing.children.find((c) => {
      const m = (c as THREE.Mesh).material;
      return Array.isArray(m) ? m[2] === resetMat : m === resetMat;
    }) as THREE.Mesh;

    // Right Wing: Camera, Light & Zoom Tactile Console
    const rightWing = new THREE.Group();
    rightWing.position.set(0.70, -0.55, -0.66);
    rightWing.rotation.y = -0.56;
    rightWing.rotation.x = -0.34;
    deskGroup.add(rightWing);

    // Right wing: camera tilt, zoom and lighting controls.
    const rightSlab = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.06, 0.46), deckMat);
    const rightTrim = new THREE.Mesh(new THREE.BoxGeometry(0.60, 0.04, 0.48), goldMat);
    rightTrim.position.y = -0.015;
    rightWing.add(rightSlab, rightTrim);

    addDeckButton(rightWing, "cam-tilt-up", -0.10, -0.07, 0.15, 0.08, "TILT ↑", "เงย");
    addDeckButton(rightWing, "cam-reset", -0.10, 0.03, 0.15, 0.08, "CTR", "ศูนย์");
    addDeckButton(rightWing, "cam-tilt-down", -0.10, 0.13, 0.15, 0.08, "TILT ↓", "ก้ม");

    addDeckButton(rightWing, "cam-zoom-in", 0.16, -0.07, 0.16, 0.08, "ZOOM +", "ขยายภาพ");
    addDeckButton(rightWing, "cam-zoom-out", 0.16, 0.03, 0.16, 0.08, "ZOOM −", "มุมกว้าง");
    addDeckButton(rightWing, "cam-light", 0.16, 0.13, 0.16, 0.08, "LIGHT", "เปิด/ปิด");
  }

  setViewerDisplay(position: THREE.Vector3, rotation: THREE.Quaternion, followsHead: boolean): void {
    this.mainDisplayPivot.visible = followsHead;
    this.wallCamera.visible = !followsHead;
    if (!followsHead) return;
    this.mainDisplayPivot.position.copy(position);
    this.group.worldToLocal(this.mainDisplayPivot.position);
    this.group.getWorldQuaternion(this.inverseRoomRotation).invert();
    this.mainDisplayPivot.quaternion.multiplyQuaternions(this.inverseRoomRotation, rotation);
  }

  private buildSeatedReference(): void {
    const chairMat = new THREE.MeshStandardMaterial({
      color: 0x150c0a,
      roughness: 0.65,
      metalness: 0.2,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: VEIL_HEX.champagneGoldDim,
      roughness: 0.35,
      metalness: 0.8,
    });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.08, 0.48), chairMat);
    seat.position.set(0, FLOOR_Y + 0.46, 0.08);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.68, 0.08), chairMat);
    back.position.set(0, FLOOR_Y + 0.84, 0.34);
    back.rotation.x = 0.1;
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.03, 0.09), goldMat);
    trim.position.set(0, FLOOR_Y + 1.18, 0.37);
    this.group.add(seat, back, trim);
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
    // 1. 3D PICO 4 VR Controls Guide Board (positioned below main feed & above gyro)
    this.controlsGroup.position.set(0, -0.21, -1.46);
    this.controlsGroup.rotation.x = -0.16;
    this.controlsGroup.visible = false;
    this.group.add(this.controlsGroup);

    const ctrlPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1.04, 0.455),
      new THREE.MeshBasicMaterial({ map: this.controlsSurf.tex, transparent: true, toneMapped: false }),
    );
    this.controlsGroup.add(ctrlPlane);

    // Hit target for top-right Close button (W=1280, H=560: x=1100..1234 -> u=0.912, y=26..74 -> v=0.91)
    this.controlsCloseHit = new THREE.Mesh(
      new THREE.PlaneGeometry(0.14, 0.055),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    );
    this.controlsCloseHit.position.set(0.415, 0.186, 0.008);
    this.controlsCloseHit.visible = false;
    this.controlsGroup.add(this.controlsCloseHit);
    this.registerTarget({ id: "controls-close", mesh: this.controlsCloseHit });

    // 2. 3D Guided Tour Card
    this.tourGroup.position.set(0, -0.28, -1.36);
    this.tourGroup.rotation.x = -0.18;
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

    // 3. 3D Tour Beacon Ring & Guiding Arrow
    this.beaconGroup.visible = false;
    this.group.add(this.beaconGroup);
    this.beaconRing = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.025, 10, 48),
      new THREE.MeshBasicMaterial({ color: 0xf0cb88, transparent: true, opacity: 0.85 }),
    );
    this.beaconRing.rotation.x = Math.PI / 2;
    this.beaconGroup.add(this.beaconRing);

    this.beaconPointer.position.set(0, -0.39, -0.99);
    this.beaconPointer.visible = false;
    this.group.add(this.beaconPointer);
    const arrowCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.028, 0.085, 12),
      new THREE.MeshBasicMaterial({ color: 0xf0cb88 }),
    );
    arrowCone.rotation.x = Math.PI / 2;
    arrowCone.position.z = 0.05;
    const arrowStem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.06, 8),
      new THREE.MeshBasicMaterial({ color: VEIL_HEX.champagneGold }),
    );
    arrowStem.rotation.x = Math.PI / 2;
    this.beaconPointer.add(arrowCone, arrowStem);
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
    this.fixedCameraMat.map = this.mainScreenMat.map;
    this.fixedCameraMat.needsUpdate = true;
  }

  private applyZoom(zoom: number): void {
    this.currentZoom = zoom;
    if (!this.videoTex) return;
    const inv = 1 / Math.max(1, zoom);
    const off = (1 - inv) / 2;
    this.videoTex.repeat.set(inv, inv);
    this.videoTex.offset.set(off, off);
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
      xrDiag: XRControllerDiag;
    },
  ): void {
    // Gentle gyro animation
    this.gyroGroup.rotation.y += dt * (snap.connected ? 0.55 : 0.12);
    this.gyroGroup.children[1].rotation.z += dt * 0.35;

    if (snap.displayZoom !== this.currentZoom) {
      this.applyZoom(snap.displayZoom);
    }

    // Physical button status lighting
    this.modeDriveMat.emissive.setHex(snap.mode === "DRIVE" ? 0x5c4218 : 0x000000);
    this.modeDriveMat.emissiveIntensity = snap.mode === "DRIVE" ? 0.75 : 0;
    this.modeVeilMat.emissive.setHex(snap.mode === "VEIL" ? 0x5c4218 : 0x000000);
    this.modeVeilMat.emissiveIntensity = snap.mode === "VEIL" ? 0.85 : 0;
    this.speedMat.emissive.setHex(snap.speedMode === 2 ? 0x5c4218 : 0x000000);
    this.speedMat.emissiveIntensity = snap.speedMode === 2 ? 0.75 : 0;
    this.tourBtnMat.emissive.setHex(opts.tourStop ? 0x5c4218 : 0x000000);
    this.tourBtnMat.emissiveIntensity = opts.tourStop ? 0.85 : 0;
    this.controlsBtnMat.emissive.setHex(opts.showControls ? 0x5c4218 : 0x000000);
    this.controlsBtnMat.emissiveIntensity = opts.showControls ? 0.85 : 0;

    // Controls guide & Tour visibility + zero overlap positioning
    this.controlsGroup.visible = opts.showControls;
    this.controlsCloseHit.visible = opts.showControls;

    const hasTour = opts.tourStop !== null;
    this.tourGroup.visible = hasTour;
    for (const h of this.tourHits) h.visible = hasTour;
    this.tourGroup.position.y = opts.showControls ? 0.24 : -0.17;
    this.tourGroup.position.z = opts.showControls ? -1.52 : -1.38;
    this.tourGroup.rotation.x = opts.showControls ? -0.05 : -0.12;

    this.beaconGroup.visible = hasTour;
    this.beaconPointer.visible = hasTour;
    if (opts.tourStop) {
      const [bx, by, bz] = opts.tourStop.beaconPos;
      this.beaconGroup.position.set(bx, by, bz);
      const pulse = 1 + Math.sin(performance.now() * 0.004) * 0.07;
      this.beaconRing.scale.setScalar(opts.tourStop.beaconRadius * pulse);
      this.beaconGroup.rotation.y += dt * 0.6;
      this.beaconPointer.lookAt(
        this.group.localToWorld(this.tmpVec.set(bx, by, bz)),
      );
    }

    this.vrHudMesh.visible = snap.xrPresenting;

    if (snap.estopLatched) {
      this.armStripMat.color.setHex(0xe06d61);
      this.estopMat.emissive.setHex(0x9e1c14);
      this.estopMat.emissiveIntensity = 1.4;
      this.estopResetMesh.visible = true;
    } else {
      this.armStripMat.color.setHex(snap.driveArmed ? 0x7ed39b : snap.connected ? 0xd5a85e : 0x6b5642);
      this.estopMat.emissive.setHex(0x3b0b08);
      this.estopResetMesh.visible = false;
    }

    // Throttle Canvas2D display redraws (~8 Hz max, and dirty-checked per panel)
    const now = performance.now();
    if (now - this.lastDrawAt < 120) return;
    this.lastDrawAt = now;

    if (!this.hasLiveVideo) {
      const mk = `${snap.robotSource}|${state.video.state}|${state.video.error ?? ""}|${snap.estopLatched}|${snap.mode}|${snap.runtime}`;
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

    if (opts.tourStop) {
      const tk = `${opts.tourStop.id}|${opts.tourIndex}|${hoveredId ?? ""}`;
      if (tk !== this.lastTourKey) {
        this.lastTourKey = tk;
        drawTourCard(this.tourSurf.ctx, opts.tourStop, opts.tourIndex, opts.tourTotal, hoveredId);
        this.tourSurf.tex.needsUpdate = true;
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
    this.videoTex?.dispose();
    this.videoTex = null;
  }
}
