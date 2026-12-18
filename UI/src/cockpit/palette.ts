import { emblemPath, registerPath } from "../brand/opticalPaths";
/**
 * VEIL visual identity tokens & Canvas2D architectural drawing helpers.
 * Subtle Thai Futurism: Obsidian / Dark Wine / Deep Burgundy / Crimson / Imperial Gold.
 */

export const VEIL_PALETTE = {
  obsidianBlack: "#100D0E",
  obsidianDeep: "#090607",
  darkWine: "#291016",
  darkBurgundy: "#291016",
  deepBurgundy: "#580F20",
  burgundyRich: "#580F20",
  crimson: "#A51E32",
  bloodRed: "#8C1A2B",
  bloodRedBright: "#C4293F",
  antiqueGold: "#98733D",
  imperialGold: "#C9A45C",
  champagne: "#E8D6AE",
  champagneGold: "#C9A45C",
  champagneGoldBright: "#E8D6AE",
  champagneGoldDim: "#98733D",
  warmIvory: "#EAE2D4",
  mutedIvory: "#BBAE9B",
  statusOk: "#7ED39B",
  statusWarn: "#E5B967",
  statusErr: "#E06D61",
} as const;

export const VEIL_HEX = {
  obsidianBlack: 0x100d0e,
  obsidianDeep: 0x090607,
  darkWine: 0x291016,
  darkBurgundy: 0x291016,
  deepBurgundy: 0x580f20,
  burgundyRich: 0x580f20,
  crimson: 0xa51e32,
  bloodRed: 0x991b2e,
  antiqueGold: 0x98733d,
  imperialGold: 0xc9a45c,
  champagne: 0xe8d6ae,
  champagneGold: 0xc9a45c,
  champagneGoldDim: 0x98733d,
  warmIvory: 0xeae2d4,
} as const;

export const VEIL_FONT = '"IBM Plex Sans Thai", "IBM Plex Sans", "Inter Variable", system-ui, sans-serif';
export const VEIL_MONO = '"IBM Plex Mono", ui-monospace, "SF Mono", Menlo, monospace';

export function roundRect(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rad, y);
  g.arcTo(x + w, y, x + w, y + h, rad);
  g.arcTo(x + w, y + h, x, y + h, rad);
  g.arcTo(x, y + h, x, y, rad);
  g.arcTo(x, y, x + w, y, rad);
  g.closePath();
}

/** Draw subtle Thai-inspired stepped corner ornaments (Lai Prajam Yam geometry). */
export function drawCornerBrackets(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  len = 22,
  color: string = VEIL_PALETTE.imperialGold,
): void {
  g.save();
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = 2;
  g.beginPath();
  // Outer Lai-stepped corner brackets
  // Top-left
  g.moveTo(x, y + len); g.lineTo(x, y); g.lineTo(x + len, y);
  // Top-right
  g.moveTo(x + w - len, y); g.lineTo(x + w, y); g.lineTo(x + w, y + len);
  // Bottom-left
  g.moveTo(x, y + h - len); g.lineTo(x, y + h); g.lineTo(x + len, y + h);
  // Bottom-right
  g.moveTo(x + w - len, y + h); g.lineTo(x + w, y + h); g.lineTo(x + w, y + h - len);
  g.stroke();

  // Inner chamfered filigree hairline step + micro Prajam Yam diamond pips
  const inset = 6;
  const sub = Math.max(8, Math.round(len * 0.48));
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(x + inset, y + inset + sub); g.lineTo(x + inset, y + inset); g.lineTo(x + inset + sub, y + inset);
  g.moveTo(x + w - inset - sub, y + inset); g.lineTo(x + w - inset, y + inset); g.lineTo(x + w - inset, y + inset + sub);
  g.moveTo(x + inset, y + h - inset - sub); g.lineTo(x + inset, y + h - inset); g.lineTo(x + inset + sub, y + h - inset);
  g.moveTo(x + w - inset - sub, y + h - inset); g.lineTo(x + w - inset, y + h - inset); g.lineTo(x + w - inset, y + h - inset - sub);
  g.stroke();

  const pip = 2.6;
  for (const [px, py] of [
    [x + inset, y + inset],
    [x + w - inset, y + inset],
    [x + inset, y + h - inset],
    [x + w - inset, y + h - inset],
  ]) {
    g.beginPath();
    g.moveTo(px, py - pip);
    g.lineTo(px + pip, py);
    g.lineTo(px, py + pip);
    g.lineTo(px - pip, py);
    g.closePath();
    g.fill();
  }
  g.restore();
}

/** Draw a subtle low-contrast Thai Prajam Yam / Kanok engraved lattice inside a panel. */
export function drawSubtleThaiEngraving(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  step = 64,
  stroke = "rgba(152, 115, 61, 0.055)",
): void {
  g.save();
  g.strokeStyle = stroke;
  g.lineWidth = 1;
  const r = step * 0.24;
  for (let py = y + step * 0.5; py < y + h - 8; py += step) {
    for (let px = x + step * 0.5; px < x + w - 8; px += step) {
      g.beginPath();
      g.moveTo(px, py - r);
      g.lineTo(px + r, py);
      g.lineTo(px, py + r);
      g.lineTo(px - r, py);
      g.closePath();
      g.stroke();
    }
  }
  g.restore();
}

/** Draw a thin ornamental horizontal separator with centered Prajam Yam diamond node. */
export function drawOrnamentalDivider(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  color = "rgba(201, 164, 92, 0.28)",
): void {
  const cx = x + w / 2;
  g.save();
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = 1.25;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(cx - 14, y);
  g.moveTo(cx + 14, y);
  g.lineTo(x + w, y);
  g.stroke();

  g.beginPath();
  g.moveTo(cx, y - 5);
  g.lineTo(cx + 5, y);
  g.lineTo(cx, y + 5);
  g.lineTo(cx - 5, y);
  g.closePath();
  g.stroke();
  g.beginPath();
  g.arc(cx, y, 1.6, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/** Draw the four-land optical register and tapered V. */
export function drawVeilSeal(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  stroke = VEIL_PALETTE.imperialGold,
  fill = "rgba(16, 13, 14, 0.92)",
): void {
  g.save();
  g.translate(cx, cy);
  g.scale(radius / 27, radius / 27);
  g.translate(-30, -30);
  g.fillStyle = fill;
  g.beginPath();
  g.arc(30, 30, 25, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = stroke;
  g.fill(new Path2D(registerPath));
  g.fillStyle = VEIL_PALETTE.warmIvory;
  g.fill(new Path2D(emblemPath));
  g.restore();
}

/** Draw a VEIL obsidian-wine glass panel frame with gold hairline & Thai corner ornaments. */
export function drawVeilPanelFrame(
  g: CanvasRenderingContext2D,
  W: number,
  H: number,
  opts: { radius?: number; highlight?: string; bgTop?: string; bgBot?: string; engraved?: boolean } = {},
): void {
  const r = opts.radius ?? 14;
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, opts.bgTop ?? "#1E0F14");
  grad.addColorStop(0.55, "#140C0E");
  grad.addColorStop(1, opts.bgBot ?? "#100D0E");
  roundRect(g, 4, 4, W - 8, H - 8, r);
  g.fillStyle = grad;
  g.fill();
  g.strokeStyle = opts.highlight ?? "rgba(152, 115, 61, 0.65)";
  g.lineWidth = 2.25;
  g.stroke();

  if (opts.engraved !== false) {
    drawSubtleThaiEngraving(g, 24, 24, W - 48, H - 48, 72, "rgba(152, 115, 61, 0.04)");
  }

  // Subtle inner recessed hairline
  roundRect(g, 11, 11, W - 22, H - 22, Math.max(6, r - 5));
  g.strokeStyle = "rgba(201, 164, 92, 0.14)";
  g.lineWidth = 1;
  g.stroke();

  drawCornerBrackets(g, 18, 18, W - 36, H - 36, 20, "rgba(201, 164, 92, 0.72)");
}
