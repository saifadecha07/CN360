/**
 * Shared VEIL PBR Material Library & Procedural Surface Maps.
 *
 * Differentiates dark industrial materials by roughness, metallic response,
 * clearcoat, and subtle procedural surface grain so obsidian, graphite,
 * titanium, elastomer, glass, and champagne-gold inlay read distinctly
 * under physical lighting.
 */
import * as THREE from "three";

export interface VeilMaterialLibrary {
  matteGraphite: THREE.MeshStandardMaterial;
  satinBlackMetal: THREE.MeshStandardMaterial;
  deepLacquer: THREE.MeshStandardMaterial;
  brushedTitanium: THREE.MeshStandardMaterial;
  elastomerRubber: THREE.MeshStandardMaterial;
  champagneGold: THREE.MeshStandardMaterial;
  architecturalBronze: THREE.MeshStandardMaterial;
  brushedSteel: THREE.MeshStandardMaterial;
  sapphireGlass: THREE.MeshStandardMaterial;
  warmCoveEmissive: THREE.MeshStandardMaterial;
  contactShadowMat(opacity?: number): THREE.MeshBasicMaterial;
  applyMaterialUpgrade(root: THREE.Object3D, highCraft: boolean): void;
  dispose(): void;
}

function makeSeededCanvas(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number, rand: () => number) => void,
  repeat = 3,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  let seed = 36024;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  draw(ctx, size, rand);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = 4;
  return tex;
}

export function createVeilMaterialLibrary(highCraft = true, enableBump = true): VeilMaterialLibrary {
  const textures: THREE.Texture[] = [];

  const brushedGrain = makeSeededCanvas(256, (ctx, s, rand) => {
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y++) {
      const band = Math.round(122 + (rand() - 0.5) * 30);
      ctx.fillStyle = `rgb(${band},${band},${band})`;
      ctx.fillRect(0, y, s, 1);
      for (let i = 0; i < 6; i++) {
        const x = Math.floor(rand() * s);
        const w = 18 + Math.floor(rand() * 54);
        const v = Math.round(115 + rand() * 34);
        ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
        ctx.fillRect(x, y, w, 1);
      }
    }
  }, 4);
  textures.push(brushedGrain);

  const beadBlast = makeSeededCanvas(128, (ctx, s, rand) => {
    const img = ctx.createImageData(s, s);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.round(118 + (rand() - 0.5) * 34);
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }, 5);
  textures.push(beadBlast);

  const engravedLattice = makeSeededCanvas(256, (ctx, s, rand) => {
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, s, s);
    // Very faint Thai Prajam Yam / diamond engraved micro-relief
    ctx.strokeStyle = "rgba(104, 104, 104, 0.36)";
    ctx.lineWidth = 1.5;
    const step = 64;
    for (let y = 0; y < s; y += step) {
      for (let x = 0; x < s; x += step) {
        const cx = x + step / 2, cy = y + step / 2;
        ctx.beginPath();
        ctx.moveTo(cx, y + 6);
        ctx.lineTo(x + step - 6, cy);
        ctx.lineTo(cx, y + step - 6);
        ctx.lineTo(x + 6, cy);
        ctx.closePath();
        ctx.stroke();
      }
    }
    for (let i = 0; i < 420; i++) {
      const v = Math.round(122 + (rand() - 0.5) * 18);
      ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
      ctx.fillRect(Math.floor(rand() * s), Math.floor(rand() * s), 2, 2);
    }
  }, 6);
  textures.push(engravedLattice);

  const shadowCanvas = document.createElement("canvas");
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const sg = shadowCanvas.getContext("2d")!;
  const grad = sg.createRadialGradient(128, 128, 14, 128, 128, 124);
  grad.addColorStop(0, "rgba(0, 0, 0, 0.78)");
  grad.addColorStop(0.45, "rgba(0, 0, 0, 0.42)");
  grad.addColorStop(0.82, "rgba(0, 0, 0, 0.12)");
  grad.addColorStop(1, "rgba(0, 0, 0, 0.0)");
  sg.fillStyle = grad;
  sg.fillRect(0, 0, 256, 256);
  const shadowTex = new THREE.CanvasTexture(shadowCanvas);
  textures.push(shadowTex);

  const matteGraphite = new THREE.MeshStandardMaterial({
    color: 0x1b1719,
    roughness: 0.62,
    metalness: 0.34,
    bumpMap: enableBump ? beadBlast : null,
    bumpScale: 0.0025,
    roughnessMap: beadBlast,
  });

  const satinBlackMetal = new THREE.MeshStandardMaterial({
    color: 0x120f10,
    roughness: 0.36,
    metalness: 0.78,
    bumpMap: enableBump ? brushedGrain : null,
    bumpScale: 0.0018,
    roughnessMap: brushedGrain,
  });

  const deepLacquer = new THREE.MeshStandardMaterial({
    color: 0x0c090a,
    roughness: highCraft ? 0.16 : 0.22,
    metalness: 0.14,
    envMapIntensity: 1.3,
  });

  const brushedTitanium = new THREE.MeshStandardMaterial({
    color: 0x353134,
    roughness: 0.30,
    metalness: 0.86,
    bumpMap: enableBump ? brushedGrain : null,
    bumpScale: 0.0022,
    roughnessMap: brushedGrain,
  });

  const elastomerRubber = new THREE.MeshStandardMaterial({
    color: 0x100d0e,
    roughness: 0.86,
    metalness: 0.02,
    bumpMap: enableBump ? beadBlast : null,
    bumpScale: 0.003,
  });

  const champagneGold = new THREE.MeshStandardMaterial({
    color: 0xc9a45c,
    roughness: 0.22,
    metalness: 0.90,
    bumpMap: enableBump ? brushedGrain : null,
    bumpScale: 0.001,
  });

  const architecturalBronze = new THREE.MeshStandardMaterial({
    color: 0x98733d,
    roughness: 0.34,
    metalness: 0.82,
    bumpMap: enableBump ? brushedGrain : null,
    bumpScale: 0.0014,
  });

  const brushedSteel = new THREE.MeshStandardMaterial({
    color: 0x72747a,
    roughness: 0.28,
    metalness: 0.90,
    bumpMap: enableBump ? brushedGrain : null,
    bumpScale: 0.0014,
  });

  const sapphireGlass = new THREE.MeshStandardMaterial({
    color: 0x0b2229,
    roughness: 0.06,
    metalness: 0.18,
    envMapIntensity: 1.45,
  });

  const warmCoveEmissive = new THREE.MeshStandardMaterial({
    color: 0xe8d6ae,
    emissive: 0xc9a45c,
    emissiveIntensity: 0.78,
    roughness: 0.45,
    metalness: 0.0,
  });

  const materials: THREE.Material[] = [
    matteGraphite,
    satinBlackMetal,
    deepLacquer,
    brushedTitanium,
    elastomerRubber,
    champagneGold,
    architecturalBronze,
    brushedSteel,
    sapphireGlass,
    warmCoveEmissive,
  ];

  const contactShadowMat = (opacity = 0.72) => {
    const mat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    materials.push(mat);
    return mat;
  };

  /** Enhance GLB-imported materials with runtime procedural grain and shadow support. */
  const applyMaterialUpgrade = (root: THREE.Object3D, enableShadows: boolean) => {
    root.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const name = node.name.toLowerCase();
      if (enableShadows && !name.includes("cove") && !name.includes("shadow") && !name.includes("led")) {
        node.castShadow = !name.includes("floor") && !name.includes("outer");
        node.receiveShadow = true;
      }
      const isArchitecture = !root.name.includes("rover") && !name.includes("rover") && !name.includes("wheel") && !name.includes("csi");
      const list = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of list) {
        if (!(m instanceof THREE.MeshStandardMaterial)) continue;
        const mn = (m.name || "").toLowerCase();
        if (mn.includes("titanium") || mn.includes("steel")) {
          if (!m.roughnessMap) m.roughnessMap = brushedGrain;
          if (enableBump && !m.bumpMap) { m.bumpMap = brushedGrain; m.bumpScale = 0.0018; }
          m.envMapIntensity = 1.08;
        } else if (mn.includes("burgundy") || mn.includes("wine")) {
          if (!m.roughnessMap) m.roughnessMap = beadBlast;
          if (enableBump && !m.bumpMap) { m.bumpMap = engravedLattice; m.bumpScale = 0.0024; }
          m.envMapIntensity = 0.95;
        } else if (mn.includes("graphite")) {
          if (enableBump && !m.bumpMap) { m.bumpMap = isArchitecture ? engravedLattice : beadBlast; m.bumpScale = isArchitecture ? 0.0022 : 0.002; }
          m.envMapIntensity = 0.92;
        } else if (mn.includes("lacquer")) {
          m.roughness = Math.min(m.roughness, 0.22);
          m.envMapIntensity = 1.22;
        } else if (mn.includes("rubber") || mn.includes("polymer") || mn.includes("elastomer")) {
          if (enableBump && !m.bumpMap) { m.bumpMap = beadBlast; m.bumpScale = 0.0028; }
          m.roughness = Math.max(m.roughness, 0.78);
          m.envMapIntensity = 0.45;
        } else if (mn.includes("gold") || mn.includes("bronze")) {
          if (!m.roughnessMap) m.roughnessMap = brushedGrain;
          m.envMapIntensity = 1.2;
        }
        m.needsUpdate = true;
      }
    });
  };

  const dispose = () => {
    textures.forEach((t) => t.dispose());
    materials.forEach((m) => m.dispose());
  };

  return {
    matteGraphite,
    satinBlackMetal,
    deepLacquer,
    brushedTitanium,
    elastomerRubber,
    champagneGold,
    architecturalBronze,
    brushedSteel,
    sapphireGlass,
    warmCoveEmissive,
    contactShadowMat,
    applyMaterialUpgrade,
    dispose,
  };
}
