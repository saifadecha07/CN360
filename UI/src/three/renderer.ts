/** Shared renderer factory: consistent colour pipeline, quality profiles, custom PMREM, resize, disposal. */
import * as THREE from "three";

export type RenderQualityProfile = "desktop-presentation" | "desktop-dev" | "pico-vr";

export interface RendererHandle {
  renderer: THREE.WebGLRenderer;
  canvas: HTMLCanvasElement;
  profile: RenderQualityProfile;
  readonly softwareRenderer: boolean;
  setQualityProfile(profile: RenderQualityProfile): void;
  requestShadowUpdate(): void;
  onResize(cb: (w: number, h: number) => void): void;
  environment(): THREE.Texture;
  dispose(): void;
}

/**
 * Custom VEIL Architectural PMREM Environment.
 *
 * Replaces generic bright studio boxes with warm champagne ceiling coves,
 * deep obsidian floor bounce, and subtle dark-graphite architectural planes
 * so brushed titanium, lacquer, rubber, and gold inlay reflect realistically.
 */
function buildVeilEnvScene(): THREE.Scene {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0c090a);

  // Dark Obsidian-Wine architectural room box
  const room = new THREE.Mesh(
    new THREE.BoxGeometry(14, 9, 14),
    new THREE.MeshBasicMaterial({ color: 0x180e11, side: THREE.BackSide }),
  );
  envScene.add(room);

  // Deep obsidian floor absorption bounce
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 14),
    new THREE.MeshBasicMaterial({ color: 0x090607 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -4.4;
  envScene.add(floor);

  // Overhead warm Champagne & Imperial Gold linear cove softboxes
  const warmCove = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.5, 2.78, 1.78) });
  for (const [x, y, z, w, d] of [
    [0, 4.3, -2.0, 6.0, 0.55],
    [0, 4.3, 2.2, 5.2, 0.45],
    [-3.4, 3.6, 0, 0.4, 6.2],
    [3.4, 3.6, 0, 0.4, 6.2],
  ]) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(w, d), warmCove);
    strip.position.set(x, y, z);
    strip.rotation.x = Math.PI / 2;
    envScene.add(strip);
  }

  // Subtle Deep Burgundy lower-wall architectural fill + soft slate rim separation
  const coolFill = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.52, 0.54, 0.62) });
  const wineFill = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 0.14, 0.22) });
  for (const sx of [-6.8, 6.8]) {
    const wallPanel = new THREE.Mesh(new THREE.PlaneGeometry(6.5, 2.2), coolFill);
    wallPanel.position.set(sx, 1.2, 0);
    wallPanel.rotation.y = sx < 0 ? Math.PI / 2 : -Math.PI / 2;
    envScene.add(wallPanel);

    const winePanel = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 2.4), wineFill);
    winePanel.position.set(sx, -1.6, 0);
    winePanel.rotation.y = sx < 0 ? Math.PI / 2 : -Math.PI / 2;
    envScene.add(winePanel);
  }

  // Warm Champagne front instrument bounce (softly highlights robot lens & console faces)
  const frontBounce = new THREE.Mesh(
    new THREE.PlaneGeometry(5.0, 2.2),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.06, 0.86, 0.58) }),
  );
  frontBounce.position.set(0, 0.3, -6.8);
  envScene.add(frontBounce);

  return envScene;
}

export function createRenderer(
  host: HTMLElement,
  opts: { xr?: boolean; shadows?: boolean; profile?: RenderQualityProfile } = {},
): RendererHandle {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: "high-performance",
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.setClearColor(0x0c090a, 1);
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.xr.enabled = !!opts.xr;

  const gl = renderer.getContext();
  const dbg = gl.getExtension("WEBGL_debug_renderer_info");
  const glName = String(
    (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) ?? "",
  );
  const softwareRenderer = /swiftshader|llvmpipe|software rasterizer|softpipe/i.test(glName);

  let currentProfile: RenderQualityProfile =
    opts.profile ?? (opts.shadows === false ? "pico-vr" : "desktop-presentation");

  const applyProfile = (profile: RenderQualityProfile) => {
    currentProfile = profile;
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    if (softwareRenderer) {
      renderer.setPixelRatio(1);
      renderer.shadowMap.enabled = profile !== "pico-vr";
    } else if (profile === "desktop-presentation") {
      renderer.setPixelRatio(Math.min(dpr, 2));
      renderer.shadowMap.enabled = true;
    } else if (profile === "desktop-dev") {
      renderer.setPixelRatio(Math.min(dpr, 1.25));
      renderer.shadowMap.enabled = true;
    } else {
      // PICO 4 VR: locked stereo cadence, rely on baked contact shadows & multi-bounce lights
      renderer.setPixelRatio(Math.min(dpr, 1.5));
      renderer.shadowMap.enabled = false;
    }
    renderer.shadowMap.needsUpdate = true;
  };
  applyProfile(currentProfile);

  const canvas = renderer.domElement;
  canvas.setAttribute("aria-hidden", "true");
  host.append(canvas);

  const listeners: Array<(w: number, h: number) => void> = [];
  const resize = () => {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    if (!renderer.xr.isPresenting) renderer.setSize(w, h, false);
    listeners.forEach((l) => l(w, h));
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);

  let env: THREE.Texture | null = null;
  let pmrem: THREE.PMREMGenerator | null = null;

  return {
    renderer,
    canvas,
    get profile() { return currentProfile; },
    get softwareRenderer() { return softwareRenderer; },
    setQualityProfile(profile) {
      if (currentProfile === profile) return;
      applyProfile(profile);
      resize();
    },
    requestShadowUpdate() {
      renderer.shadowMap.needsUpdate = true;
    },
    onResize(cb) { listeners.push(cb); resize(); },
    environment() {
      if (!env) {
        pmrem = new THREE.PMREMGenerator(renderer);
        const scene = buildVeilEnvScene();
        env = pmrem.fromScene(scene, 0.045).texture;
        disposeTree(scene);
      }
      return env;
    },
    dispose() {
      ro.disconnect();
      renderer.setAnimationLoop(null);
      env?.dispose();
      pmrem?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}

/** Dispose every geometry/material/texture under an object. */
export function disposeTree(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mat of mats) {
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
      mat.dispose();
    }
  });
}
