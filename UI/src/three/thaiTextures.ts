/**
 * Canvas textures for the Thai pattern library in 3D (see brand/patterns.ts for the 2D tiles).
 * Shared by the VR pavilion and the robot stage so both floors carry the same inlay.
 */
import * as THREE from "three";

export interface InlayOptions {
  /** Canvas size in px (square). */
  size?: number;
  /** Background fill; null = transparent. */
  background?: CanvasGradient | string | null | ((g: CanvasRenderingContext2D, s: number) => void);
  /** Ring radii as fractions of the half-size. */
  rings?: number[];
  /** Prajam Yam band radius as a fraction of the half-size. */
  band?: number;
  count?: number;
  /** Petal radius in px. */
  petal?: number;
  ink?: string;
  ringInk?: string;
}

/** Concentric rings and a band of Prajam Yam quatrefoils, like a lacquer inlay. */
export function inlayTexture(o: InlayOptions = {}): THREE.CanvasTexture {
  const S = o.size ?? 1024;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d")!;
  const cx = S / 2;
  if (typeof o.background === "function") o.background(g, S);
  else if (o.background) { g.fillStyle = o.background; g.fillRect(0, 0, S, S); }

  g.strokeStyle = o.ringInk ?? "rgba(245,245,243,0.10)";
  g.lineWidth = 2;
  for (const r of o.rings ?? []) { g.beginPath(); g.arc(cx, cx, r * cx, 0, Math.PI * 2); g.stroke(); }

  const n = o.count ?? 36, rr = (o.band ?? 0.47) * cx, p = o.petal ?? 13;
  g.strokeStyle = o.ink ?? "rgba(201,203,201,0.22)";
  g.lineWidth = 1.6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    g.save();
    g.translate(cx + Math.cos(a) * rr, cx + Math.sin(a) * rr);
    g.rotate(a);
    g.beginPath(); g.moveTo(0, -p * 2.1); g.lineTo(p * 2.1, 0); g.lineTo(0, p * 2.1); g.lineTo(-p * 2.1, 0); g.closePath(); g.stroke();
    for (const [dx, dy] of [[0, -p / 2], [0, p / 2], [-p / 2, 0], [p / 2, 0]]) { g.beginPath(); g.arc(dx, dy, p / 2, 0, Math.PI * 2); g.stroke(); }
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
