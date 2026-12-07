/**
 * Thai contemporary pattern library — abstract, single-colour tiles.
 *
 *   prajam   Prajam Yam: four-petal quatrefoil on a diamond lattice (amulet geometry)
 *   kanok    Kanok: flowing flame/leaf S-curves, reduced to thin lines
 *   mudmee   Mudmee: stepped "blurred" diamonds of tie-dyed silk
 *   lattice  Ventilation grille (ช่องลม) of Thai wooden houses
 *   phikun   Dok Phikun: eight-petal blossom, used sparingly as a seal
 *
 * Each tile is drawn with one colour and low opacity so it reads as texture,
 * not ornament. installPatterns() exposes them as CSS custom properties
 * (--pat-<name>-light / --pat-<name>-dark) so CSS and TS share one source.
 */

export type PatternName = "prajam" | "kanok" | "mudmee" | "lattice" | "phikun";

const TILES: Record<PatternName, (c: string) => { w: number; h: number; body: string }> = {
  prajam: (c) => ({ w: 40, h: 40, body:
    `<g fill="none" stroke="${c}" stroke-width="1"><path d="M20 0 L40 20 L20 40 L0 20 Z"/>` +
    `<circle cx="20" cy="15.5" r="4.5"/><circle cx="20" cy="24.5" r="4.5"/><circle cx="15.5" cy="20" r="4.5"/><circle cx="24.5" cy="20" r="4.5"/></g>` +
    `<circle cx="20" cy="20" r="1.2" fill="${c}"/>` }),
  kanok: (c) => ({ w: 64, h: 32, body:
    `<g fill="none" stroke="${c}" stroke-width="1" stroke-linecap="round">` +
    `<path d="M0 24 C12 24 14 8 26 8 C34 8 34 18 28 18 C24 18 24 12 28 12"/>` +
    `<path d="M32 24 C44 24 46 8 58 8 C66 8 66 18 60 18 C56 18 56 12 60 12"/>` +
    `<path d="M0 30 H64" opacity="0.5"/></g>` }),
  mudmee: (c) => ({ w: 36, h: 36, body:
    `<g fill="${c}"><path d="M18 3 L33 18 L18 33 L3 18 Z" opacity="0.25"/><path d="M18 9 L27 18 L18 27 L9 18 Z" opacity="0.45"/>` +
    `<rect x="16" y="16" width="4" height="4"/><rect x="0" y="0" width="3" height="3" opacity="0.6"/><rect x="33" y="33" width="3" height="3" opacity="0.6"/></g>` }),
  lattice: (c) => ({ w: 24, h: 24, body:
    `<g fill="none" stroke="${c}" stroke-width="1"><rect x="2" y="2" width="20" height="20" rx="1"/><path d="M12 5 V19 M5 12 H19"/></g>` }),
  phikun: (c) => ({ w: 48, h: 48, body:
    `<g transform="translate(24 24)" fill="${c}">` +
    Array.from({ length: 8 }, (_, i) => `<path d="M0 -3 C2.6 -6 2.2 -11 0 -13 C-2.2 -11 -2.6 -6 0 -3 Z" transform="rotate(${i * 45})"/>`).join("") +
    `</g>` }),
};

export function patternSVG(name: PatternName, color: string): string {
  const t = TILES[name](color);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${t.w}" height="${t.h}" viewBox="0 0 ${t.w} ${t.h}">${t.body}</svg>`;
}

export function patternUrl(name: PatternName, color: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(patternSVG(name, color))}")`;
}

export const PATTERNS: PatternName[] = ["prajam", "kanok", "mudmee", "lattice", "phikun"];

/** Expose every pattern as CSS variables in a light and a dark ink. */
export function installPatterns(root: HTMLElement = document.documentElement): void {
  for (const name of PATTERNS) {
    root.style.setProperty(`--pat-${name}-light`, patternUrl(name, "#ffffff"));
    root.style.setProperty(`--pat-${name}-dark`, patternUrl(name, "#090909"));
  }
}
