/**
 * VEIL visual identity tokens & Canvas2D architectural drawing helpers.
 * Matches the luxury Obsidian / Dark Burgundy / Champagne Gold aesthetic.
 */

export const VEIL_PALETTE = {
  obsidianBlack: "#100A09",
  obsidianDeep: "#090504",
  darkBurgundy: "#301612",
  burgundyRich: "#471C16",
  bloodRed: "#812E27",
  bloodRedBright: "#B64036",
  champagneGold: "#D5A85E",
  champagneGoldBright: "#F0CB88",
  champagneGoldDim: "#846437",
  warmIvory: "#F3E6D0",
  mutedIvory: "#B9A58C",
  statusOk: "#7ED39B",
  statusWarn: "#E5B967",
  statusErr: "#E06D61",
} as const;

export const VEIL_HEX = {
  obsidianBlack: 0x100a09,
  obsidianDeep: 0x090504,
  darkBurgundy: 0x301612,
  burgundyRich: 0x4b1d17,
  bloodRed: 0x812e27,
  champagneGold: 0xd5a85e,
  champagneGoldDim: 0x73562b,
  warmIvory: 0xf3e6d0,
} as const;

export const VEIL_FONT = '"IBM Plex Sans Thai", "Inter Variable", system-ui, sans-serif';
export const VEIL_MONO = 'ui-monospace, "SF Mono", "Inter Variable", monospace';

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

/** Draw Champagne Gold architectural corner brackets inside a panel. */
export function drawCornerBrackets(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  len = 22,
  color: string = VEIL_PALETTE.champagneGold,
): void {
  g.save();
  g.strokeStyle = color;
  g.lineWidth = 2.5;
  g.beginPath();
  // Top-left
  g.moveTo(x, y + len); g.lineTo(x, y); g.lineTo(x + len, y);
  // Top-right
  g.moveTo(x + w - len, y); g.lineTo(x + w, y); g.lineTo(x + w, y + len);
  // Bottom-left
  g.moveTo(x, y + h - len); g.lineTo(x, y + h); g.lineTo(x + len, y + h);
  // Bottom-right
  g.moveTo(x + w - len, y + h); g.lineTo(x + w, y + h); g.lineTo(x + w, y + h - len);
  g.stroke();
  g.restore();
}

/** Draw the signature rotated diamond VEIL seal with 'V'. */
export function drawVeilSeal(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  stroke = VEIL_PALETTE.champagneGold,
  fill = "rgba(16, 10, 9, 0.9)",
): void {
  g.save();
  g.translate(cx, cy);
  g.save();
  g.rotate(Math.PI / 4);
  g.fillStyle = fill;
  g.fillRect(-radius, -radius, radius * 2, radius * 2);
  g.strokeStyle = stroke;
  g.lineWidth = Math.max(2, radius * 0.11);
  g.strokeRect(-radius, -radius, radius * 2, radius * 2);
  g.strokeStyle = "rgba(213, 168, 94, 0.35)";
  g.lineWidth = 1.5;
  g.strokeRect(-radius * 0.76, -radius * 0.76, radius * 1.52, radius * 1.52);
  g.restore();
  g.fillStyle = VEIL_PALETTE.warmIvory;
  g.font = `600 ${Math.round(radius * 1.15)}px Georgia, serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("V", 0, 2);
  g.restore();
}

/** Draw a VEIL dark obsidian glass panel frame with gold hairline & corner ornaments. */
export function drawVeilPanelFrame(
  g: CanvasRenderingContext2D,
  W: number,
  H: number,
  opts: { radius?: number; highlight?: string; bgTop?: string; bgBot?: string } = {},
): void {
  const r = opts.radius ?? 26;
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, opts.bgTop ?? "#1A100E");
  grad.addColorStop(1, opts.bgBot ?? "#0C0706");
  roundRect(g, 4, 4, W - 8, H - 8, r);
  g.fillStyle = grad;
  g.fill();
  g.strokeStyle = opts.highlight ?? "rgba(213, 168, 94, 0.45)";
  g.lineWidth = 2.5;
  g.stroke();
  drawCornerBrackets(g, 18, 18, W - 36, H - 36, 20, "rgba(213, 168, 94, 0.65)");
}
