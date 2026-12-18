/**
 * Thai contemporary pattern library — abstract, single-colour tiles.
 *
 *   prajam   Prajam Yam: four-petal quatrefoil on a diamond lattice (amulet geometry)
 *   kanok    Kanok: flowing flame/leaf S-curves, reduced to thin lines
 *   mudmee   Mudmee: stepped "blurred" diamonds of tie-dyed silk
 *   lattice  Ventilation grille (ช่องลม) of Thai wooden houses
 *   phikun   Dok Phikun: eight-petal blossom, used sparingly as a seal
 *   kanokband  Kanok scroll border (ลายกนกเปลว) for horizontal frieze bands
 *   prajamrow  Prajam Yam row (ลายประจำยามก้ามปู) for thin dividers
 *
 * Each tile is drawn with one colour and low opacity so it reads as texture,
 * not ornament. installPatterns() exposes them as CSS custom properties
 * (--pat-<name>-light / --pat-<name>-dark) so CSS and TS share one source.
 */

export type PatternName = "prajam" | "kanok" | "mudmee" | "lattice" | "phikun" | "kanokband" | "prajamrow";

const TILES: Record<PatternName, (c: string) => { w: number; h: number; body: string }> = {
  prajam: (c) => ({ w: 48, h: 48, body:
    `<g fill="none" stroke="${c}" stroke-width="0.95"><path d="M24 2 L46 24 L24 46 L2 24 Z"/>` +
    `<path d="M24 8 L40 24 L24 40 L8 24 Z" opacity="0.5"/>` +
    `<circle cx="24" cy="18.2" r="4.6"/><circle cx="24" cy="29.8" r="4.6"/><circle cx="18.2" cy="24" r="4.6"/><circle cx="29.8" cy="24" r="4.6"/></g>` +
    `<circle cx="24" cy="24" r="1.4" fill="${c}"/>` }),
  kanok: (c) => ({ w: 64, h: 32, body:
    `<g fill="none" stroke="${c}" stroke-width="1" stroke-linecap="round">` +
    `<path d="M0 24 C12 24 14 8 26 8 C34 8 34 18 28 18 C24 18 24 12 28 12"/>` +
    `<path d="M32 24 C44 24 46 8 58 8 C66 8 66 18 60 18 C56 18 56 12 60 12"/>` +
    `<path d="M0 30 H64" opacity="0.45"/></g>` }),
  mudmee: (c) => ({ w: 36, h: 36, body:
    `<g fill="${c}"><path d="M18 3 L33 18 L18 33 L3 18 Z" opacity="0.25"/><path d="M18 9 L27 18 L18 27 L9 18 Z" opacity="0.45"/>` +
    `<rect x="16" y="16" width="4" height="4"/><rect x="0" y="0" width="3" height="3" opacity="0.6"/><rect x="33" y="33" width="3" height="3" opacity="0.6"/></g>` }),
  lattice: (c) => ({ w: 28, h: 28, body:
    `<g fill="none" stroke="${c}" stroke-width="0.95"><rect x="2" y="2" width="24" height="24" rx="1"/>` +
    `<path d="M14 5 V23 M5 14 H23"/><path d="M14 2 L26 14 L14 26 L2 14 Z" opacity="0.45"/></g>` }),
  phikun: (c) => ({ w: 48, h: 48, body:
    `<g transform="translate(24 24)" fill="${c}">` +
    Array.from({ length: 8 }, (_, i) => `<path d="M0 -3 C2.6 -6 2.2 -11 0 -13 C-2.2 -11 -2.6 -6 0 -3 Z" transform="rotate(${i * 45})"/>`).join("") +
    `<circle r="2.2" opacity="0.65"/></g>` }),
  kanokband: (c) => ({ w: 72, h: 16, body:
    `<g fill="none" stroke="${c}" stroke-width="0.9" stroke-linecap="round">` +
    `<path d="M0 1.5 H72 M0 14.5 H72" opacity="0.6"/>` +
    `<path d="M2 12 C8 12 10 4 17 4 C22 4 22 10 18 10 C15.5 10 15.5 7 18 7"/>` +
    `<path d="M34 12 C28 12 26 4 19 4" opacity="0.55"/>` +
    `<path d="M38 12 C44 12 46 4 53 4 C58 4 58 10 54 10 C51.5 10 51.5 7 54 7"/>` +
    `<path d="M70 12 C64 12 62 4 55 4" opacity="0.55"/></g>` +
    `<path d="M36 5 L39 8 L36 11 L33 8 Z" fill="${c}"/>` }),
  prajamrow: (c) => ({ w: 28, h: 12, body:
    `<g fill="none" stroke="${c}" stroke-width="0.85"><path d="M14 1 L19 6 L14 11 L9 6 Z"/>` +
    `<path d="M0 6 H7.5 M20.5 6 H28" opacity="0.55"/></g>` +
    `<g fill="${c}"><circle cx="14" cy="3.9" r="1.1"/><circle cx="14" cy="8.1" r="1.1"/><circle cx="11.9" cy="6" r="1.1"/><circle cx="16.1" cy="6" r="1.1"/></g>` }),
};

export function patternSVG(name: PatternName, color: string): string {
  const t = TILES[name](color);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${t.w}" height="${t.h}" viewBox="0 0 ${t.w} ${t.h}">${t.body}</svg>`;
}

export function patternUrl(name: PatternName, color: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(patternSVG(name, color))}")`;
}

export const PATTERNS: PatternName[] = ["prajam", "kanok", "mudmee", "lattice", "phikun", "kanokband", "prajamrow"];

/** Expose every pattern as CSS variables in light, dark, burgundy, and gold inks. */
export function installPatterns(root: HTMLElement = document.documentElement): void {
  for (const name of PATTERNS) {
    root.style.setProperty(`--pat-${name}-light`, patternUrl(name, "#ffffff"));
    root.style.setProperty(`--pat-${name}-dark`, patternUrl(name, "#090909"));
    root.style.setProperty(`--pat-${name}-burgundy`, patternUrl(name, "rgba(88, 15, 32, 0.36)"));
    root.style.setProperty(`--pat-${name}-gold`, patternUrl(name, "rgba(201, 164, 92, 0.085)"));
    root.style.setProperty(`--pat-${name}-gilt`, patternUrl(name, "rgba(201, 164, 92, 0.62)"));
  }
}
