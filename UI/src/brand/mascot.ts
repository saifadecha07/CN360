/**
 * Lom (ลม, "wind") — the VEIL companion.
 *
 * One parametric SVG so every screen draws the same character with the same
 * proportions. Lom is a presentation and guidance layer only: it never reads
 * or writes hardware and never shows a number of its own. Whatever it says
 * comes from services/companion.ts, which derives it from real app state.
 *
 * Silhouette (recognisable in monochrome):
 *   - wide ceramic capsule head, glossy black face display, light-glyph eyes
 *   - a single swept Kanok-flame fin on the crown (the signature shape)
 *   - brushed-silver ear pods
 *   - egg torso with a Prajam Yam quatrefoil emblem
 *   - a woven scarf (Mudmee step-diamond) whose tail flows like wind
 *
 * Proportions: head 124 × 104, body 76 × 84, total height 230 in a 200 × 240 box.
 */

export type MascotPose = "idle" | "standing" | "wave" | "welcome" | "think" | "explore" | "warn" | "success";
export type MascotView = "front" | "threeQuarter" | "side" | "back";
export type ScarfTone = "lacquer" | "indigo";

export interface MascotOptions {
  pose?: MascotPose;
  view?: MascotView;
  scarf?: ScarfTone;
  /** Accessible name. Omit for decorative use (aria-hidden). */
  title?: string;
  /** Animate idle breathing / blinking / waving (always off under reduced motion). */
  animate?: boolean;
}

export const MASCOT_POSES: MascotPose[] = ["idle", "standing", "wave", "welcome", "think", "explore", "warn", "success"];
export const MASCOT_VIEWS: MascotView[] = ["front", "threeQuarter", "side", "back"];

/** Arm angles in degrees around each shoulder. Negative raises the right arm, positive raises the left. */
const ARMS: Record<MascotPose, { l: number; r: number }> = {
  idle: { l: 0, r: 0 },
  standing: { l: 0, r: 0 },
  wave: { l: 6, r: -122 },
  welcome: { l: 48, r: -48 },
  think: { l: 4, r: -142 },
  explore: { l: 78, r: -6 },
  warn: { l: 26, r: -26 },
  success: { l: 128, r: -128 },
};

type Eyes = "neutral" | "happy" | "up" | "side" | "focus";
const EYES: Record<MascotPose, Eyes> = {
  idle: "neutral", standing: "neutral", wave: "happy", welcome: "happy",
  think: "up", explore: "side", warn: "focus", success: "happy",
};

let uid = 0;

const C = {
  ceramic: "#fbfbf9",
  ceramicShade: "#d9d9d5",
  line: "#bdbdb8",
  silver: "#a9aba9",
  silverDark: "#6f716f",
  face: "#0a0a0a",
  glow: "#ffffff",
  hand: "#151515",
};

const SCARF: Record<ScarfTone, { base: string; weave: string; edge: string }> = {
  lacquer: { base: "#141414", weave: "#e9e7e1", edge: "#b49a66" },
  indigo: { base: "#263b55", weave: "#b7a68e", edge: "#b49a66" },
};

function eyesFor(kind: Eyes): string {
  const L = 80, R = 120, Y = 92;
  switch (kind) {
    case "happy":
      return `<path d="M${L - 9} ${Y + 4} Q${L} ${Y - 9} ${L + 9} ${Y + 4}" /><path d="M${R - 9} ${Y + 4} Q${R} ${Y - 9} ${R + 9} ${Y + 4}" />`;
    case "up":
      return `<rect class="m-eye" x="${L - 3}" y="${Y - 16}" width="13" height="18" rx="6.5" /><rect class="m-eye" x="${R - 3}" y="${Y - 16}" width="13" height="18" rx="6.5" />`;
    case "side":
      return `<rect class="m-eye" x="${L - 15}" y="${Y - 10}" width="13" height="20" rx="6.5" /><rect class="m-eye" x="${R - 15}" y="${Y - 10}" width="13" height="20" rx="6.5" />`;
    case "focus":
      // Flat upper lid: attentive, not alarmed.
      return `<path class="m-eye" d="M${L - 7} ${Y - 4} H${L + 7} V${Y + 4} A7 7 0 0 1 ${L - 7} ${Y + 4} Z" /><path class="m-eye" d="M${R - 7} ${Y - 4} H${R + 7} V${Y + 4} A7 7 0 0 1 ${R - 7} ${Y + 4} Z" />`;
    default:
      return `<rect class="m-eye" x="${L - 6.5}" y="${Y - 10}" width="13" height="20" rx="6.5" /><rect class="m-eye" x="${R - 6.5}" y="${Y - 10}" width="13" height="20" rx="6.5" />`;
  }
}

/** Prajam Yam: four petals in a diamond, the VEIL chest emblem. */
function emblem(cx: number, cy: number, s = 1): string {
  const p = 4.2 * s;
  return `<g class="m-emblem" transform="translate(${cx} ${cy})">
    <rect x="${-9 * s}" y="${-9 * s}" width="${18 * s}" height="${18 * s}" rx="${2 * s}" transform="rotate(45)" fill="none" stroke="${C.silverDark}" stroke-width="1.4"/>
    <circle cx="0" cy="${-p}" r="${p}" fill="${C.silver}"/><circle cx="0" cy="${p}" r="${p}" fill="${C.silver}"/>
    <circle cx="${-p}" cy="0" r="${p}" fill="${C.silver}"/><circle cx="${p}" cy="0" r="${p}" fill="${C.silver}"/>
    <circle r="${1.8 * s}" fill="${C.face}"/></g>`;
}

/** Kanok flame fin — the crown signature. */
const FIN = `<path class="m-fin" d="M96 40 C95 26 104 14 121 6 C115 15 116 22 120 27 C113 27 108 33 108 41 Z" />`;

function arm(side: "l" | "r", deg: number): string {
  const sx = side === "l" ? 64 : 136, sy = 160;
  const dir = side === "l" ? -1 : 1;
  return `<g class="m-arm m-arm--${side}" transform="rotate(${deg} ${sx} ${sy})"><g class="m-arm-in" style="transform-origin:${sx}px ${sy}px">
    <ellipse cx="${sx + dir * 8}" cy="${sy + 20}" rx="9.5" ry="20" transform="rotate(${-dir * 16} ${sx + dir * 8} ${sy + 20})" fill="url(#CER)" stroke="${C.line}" stroke-width="1"/>
    <circle cx="${sx + dir * 14}" cy="${sy + 40}" r="8.5" fill="${C.hand}"/>
    <circle cx="${sx + dir * 12}" cy="${sy + 37}" r="2.4" fill="#ffffff" opacity="0.28"/></g></g>`;
}

function scarfBand(): string {
  return `<path class="m-scarf" d="M56 134 Q100 152 144 134 L147 149 Q100 170 53 149 Z" fill="url(#WEAVE)" stroke="url(#EDGE)" stroke-width="1.6"/>`;
}

function scarfTail(flip = false): string {
  const d = "M124 150 C146 152 164 160 188 150 C182 166 168 178 146 180 L152 170 C142 172 134 166 126 164 Z";
  return `<path class="m-scarf m-tail" d="${d}" fill="url(#WEAVE)" stroke="url(#EDGE)" stroke-width="1.4"${flip ? ' transform="translate(200 0) scale(-1 1)"' : ""}/>`;
}

function defs(id: string, scarf: ScarfTone): string {
  const s = SCARF[scarf];
  return `<defs>
    <linearGradient id="${id}CER" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="${C.ceramic}"/><stop offset="1" stop-color="${C.ceramicShade}"/></linearGradient>
    <linearGradient id="${id}FACE" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a2a2a"/><stop offset="0.35" stop-color="${C.face}"/><stop offset="1" stop-color="#000"/></linearGradient>
    <linearGradient id="${id}SIL" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e2e3e1"/><stop offset="0.5" stop-color="${C.silver}"/><stop offset="1" stop-color="${C.silverDark}"/></linearGradient>
    <linearGradient id="${id}EDGE" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${s.edge}" stop-opacity="0.9"/><stop offset="1" stop-color="${s.edge}" stop-opacity="0.5"/></linearGradient>
    <pattern id="${id}WEAVE" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(-8)">
      <rect width="12" height="12" fill="${s.base}"/>
      <path d="M6 1.5 L10.5 6 L6 10.5 L1.5 6 Z" fill="none" stroke="${s.weave}" stroke-width="1" opacity="0.75"/>
      <path d="M6 4.5 L7.5 6 L6 7.5 L4.5 6 Z" fill="${s.weave}" opacity="0.9"/>
    </pattern>
    <filter id="${id}GLOW" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>`;
}

function poseExtras(pose: MascotPose): string {
  switch (pose) {
    case "think":
      return `<g class="m-extra m-dots" fill="currentColor" opacity="0.55"><circle cx="160" cy="32" r="3"/><circle cx="171" cy="20" r="4"/><circle cx="184" cy="6" r="5"/></g>`;
    case "warn":
      return `<g class="m-extra m-badge" transform="translate(170 34)"><rect x="-13" y="-13" width="26" height="26" rx="6" transform="rotate(45)" fill="currentColor"/><rect x="-1.6" y="-8" width="3.2" height="10" rx="1.6" fill="var(--m-badge-ink, #fff)"/><circle cy="6.5" r="2" fill="var(--m-badge-ink, #fff)"/></g>`;
    case "success":
      // Dok Phikun (Mimusops) eight-petal blossoms.
      return [[22, 40, 1], [178, 28, 0.8], [186, 96, 0.6]].map(([x, y, s]) =>
        `<g class="m-extra m-phikun" transform="translate(${x} ${y}) scale(${s})" fill="currentColor" opacity="0.6">${
          Array.from({ length: 8 }, (_, i) => `<path d="M0 -2.5 C2.4 -5 2 -9 0 -11 C-2 -9 -2.4 -5 0 -2.5 Z" transform="rotate(${i * 45})"/>`).join("")
        }<circle r="1.6"/></g>`).join("");
    case "explore":
      return `<g class="m-extra" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity="0.45"><path d="M28 70 Q18 92 28 114"/><path d="M16 62 Q2 92 16 122"/></g>`;
    default:
      return "";
  }
}

function frontBody(pose: MascotPose, eyes: Eyes, view: "front" | "threeQuarter"): string {
  const a = ARMS[pose];
  const tq = view === "threeQuarter";
  const fx = tq ? 11 : 0; // face shift for the three-quarter turn
  return `
    <ellipse cx="100" cy="233" rx="48" ry="5.5" fill="#000" opacity="0.16"/>
    <ellipse cx="${tq ? 84 : 80}" cy="221" rx="15" ry="9.5" fill="url(#CER)" stroke="${C.line}"/>
    <ellipse cx="${tq ? 124 : 120}" cy="221" rx="15" ry="9.5" fill="url(#CER)" stroke="${C.line}"/>
    <g class="m-body">
      <ellipse cx="100" cy="182" rx="39" ry="42" fill="url(#CER)" stroke="${C.line}"/>
      <path d="M68 196 Q100 210 132 196" fill="none" stroke="${C.silver}" stroke-width="1.2" opacity="0.7"/>
      ${emblem(100 + fx * 0.7, 180)}
      ${tq ? scarfTail(true) : ""}
      ${scarfBand()}
      <g class="m-head">
        ${tq ? `<ellipse cx="44" cy="92" rx="9" ry="15" fill="url(#SIL)"/>` : `<circle cx="38" cy="92" r="15" fill="url(#SIL)"/><circle cx="38" cy="92" r="7" fill="${C.silverDark}"/>`}
        ${tq ? "" : `<circle cx="162" cy="92" r="15" fill="url(#SIL)"/><circle cx="162" cy="92" r="7" fill="${C.silverDark}"/>`}
        ${FIN.replace('class="m-fin"', `class="m-fin" fill="url(#SIL)" transform="translate(${fx * 0.6} 0)"`)}
        <rect x="38" y="36" width="124" height="104" rx="50" fill="url(#CER)" stroke="${C.line}"/>
        <path d="M58 46 Q100 34 142 46" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity="0.8"/>
        <g transform="translate(${fx} 0)">
          <rect x="${tq ? 54 : 52}" y="58" width="${tq ? 92 : 96}" height="66" rx="31" fill="url(#FACE)"/>
          <path d="M64 66 Q90 58 118 62" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" opacity="0.18"/>
          <g class="m-eyes" fill="${C.glow}" stroke="${C.glow}" stroke-width="5" stroke-linecap="round" filter="url(#GLOW)">${
            eyes === "happy" ? eyesFor(eyes).replace(/<path /g, '<path fill="none" ') : eyesFor(eyes).replace(/class="m-eye"/g, 'class="m-eye" stroke="none"')
          }</g>
        </g>
      </g>
      ${tq ? "" : scarfTail()}
      ${arm("l", a.l)}
      ${arm("r", a.r)}
    </g>`;
}

function sideBody(pose: MascotPose, eyes: Eyes): string {
  const raised = ARMS[pose].r < -60;
  return `
    <ellipse cx="100" cy="233" rx="40" ry="5" fill="#000" opacity="0.16"/>
    <ellipse cx="104" cy="221" rx="22" ry="9.5" fill="url(#CER)" stroke="${C.line}"/>
    <g class="m-body">
      <path class="m-scarf m-tail" d="M76 148 C56 152 40 164 18 156 C26 170 40 180 62 182 L56 172 C68 172 74 166 82 162 Z" fill="url(#WEAVE)" stroke="url(#EDGE)" stroke-width="1.4"/>
      <ellipse cx="100" cy="182" rx="33" ry="42" fill="url(#CER)" stroke="${C.line}"/>
      <path d="M70 140 Q100 158 130 140 L132 152 Q100 172 68 152 Z" fill="url(#WEAVE)" stroke="url(#EDGE)" stroke-width="1.4"/>
      <g class="m-head">
        ${FIN.replace('class="m-fin"', 'class="m-fin" fill="url(#SIL)" transform="translate(-14 0)"')}
        <rect x="48" y="36" width="108" height="104" rx="50" fill="url(#CER)" stroke="${C.line}"/>
        <circle cx="92" cy="92" r="15" fill="url(#SIL)"/><circle cx="92" cy="92" r="7" fill="${C.silverDark}"/>
        <path d="M128 58 H138 A26 26 0 0 1 156 82 V100 A26 26 0 0 1 138 124 H128 Z" fill="url(#FACE)"/>
        <g class="m-eyes" fill="${C.glow}" filter="url(#GLOW)">${
          eyes === "happy" ? `<path d="M138 96 Q144 84 150 96" fill="none" stroke="${C.glow}" stroke-width="5" stroke-linecap="round"/>`
          : `<rect class="m-eye" x="140" y="${eyes === "up" ? 76 : 82}" width="9" height="20" rx="4.5"/>`
        }</g>
      </g>
      <g class="m-arm m-arm--r" transform="rotate(${raised ? -120 : -8} 104 160)"><g class="m-arm-in" style="transform-origin:104px 160px">
        <ellipse cx="108" cy="180" rx="9.5" ry="20" fill="url(#CER)" stroke="${C.line}"/><circle cx="110" cy="200" r="8.5" fill="${C.hand}"/></g></g>
    </g>`;
}

function backBody(): string {
  // The back carries a ventilation lattice (ช่องลม) — the same grille as Thai house gables.
  const vents = Array.from({ length: 3 }, (_, r) => Array.from({ length: 3 }, (_, c) =>
    `<rect x="${88 + c * 9}" y="${172 + r * 9}" width="6" height="6" rx="1" transform="rotate(45 ${91 + c * 9} ${175 + r * 9})" fill="${C.silverDark}" opacity="0.7"/>`).join("")).join("");
  return `
    <ellipse cx="100" cy="233" rx="48" ry="5.5" fill="#000" opacity="0.16"/>
    <ellipse cx="80" cy="221" rx="15" ry="9.5" fill="url(#CER)" stroke="${C.line}"/>
    <ellipse cx="120" cy="221" rx="15" ry="9.5" fill="url(#CER)" stroke="${C.line}"/>
    <g class="m-body">
      ${arm("l", 0)}${arm("r", 0)}
      <ellipse cx="100" cy="182" rx="39" ry="42" fill="url(#CER)" stroke="${C.line}"/>
      ${vents}
      <g class="m-head">
        <circle cx="38" cy="92" r="15" fill="url(#SIL)"/><circle cx="162" cy="92" r="15" fill="url(#SIL)"/>
        ${FIN.replace('class="m-fin"', 'class="m-fin" fill="url(#SIL)" transform="translate(208 0) scale(-1 1)"')}
        <rect x="38" y="36" width="124" height="104" rx="50" fill="url(#CER)" stroke="${C.line}"/>
        <path d="M70 60 Q100 52 130 60" fill="none" stroke="${C.line}" stroke-width="1.2"/>
      </g>
      ${scarfBand()}
      <path class="m-scarf" d="M92 150 C88 168 84 190 74 206 L88 204 C94 188 98 170 100 152 Z" fill="url(#WEAVE)" stroke="url(#EDGE)" stroke-width="1.2"/>
      <path class="m-scarf m-tail" d="M106 150 C114 166 126 180 142 192 L148 182 C134 172 120 162 112 148 Z" fill="url(#WEAVE)" stroke="url(#EDGE)" stroke-width="1.2"/>
      <circle cx="100" cy="150" r="7" fill="url(#WEAVE)" stroke="url(#EDGE)" stroke-width="1.2"/>
    </g>`;
}

/** The SVG markup for one mascot. Pure: same options → same drawing (ids are made unique per call). */
export function mascotSVG(opts: MascotOptions = {}): string {
  const pose = opts.pose ?? "idle";
  const view = opts.view ?? "front";
  const id = `m${++uid}`;
  const eyes = EYES[pose];
  const body = view === "side" ? sideBody(pose, eyes) : view === "back" ? backBody() : frontBody(pose, eyes, view);
  const extras = view === "front" || view === "threeQuarter" ? poseExtras(pose) : "";
  const a11y = opts.title ? `role="img" aria-labelledby="${id}t"` : `aria-hidden="true" focusable="false"`;
  const title = opts.title ? `<title id="${id}t">${escapeXml(opts.title)}</title>` : "";
  // Local ids (#CER, #FACE…) are rewritten to unique ones so several mascots can share a page.
  const inner = (defs(id, opts.scarf ?? "lacquer") + body + extras)
    .replace(/url\(#([A-Z]+)\)/g, (_m, k) => `url(#${id}${k})`);
  return `<svg class="mascot-svg" viewBox="0 0 200 240" xmlns="http://www.w3.org/2000/svg" ${a11y}>${title}${inner}</svg>`;
}

/** A mascot element with pose/view classes, ready to drop into a screen. */
export function mascot(opts: MascotOptions = {}): HTMLElement {
  const el = document.createElement("span");
  setMascot(el, opts);
  return el;
}

/** Redraw an existing mascot element in place (pose changes, companion moods). */
export function setMascot(el: HTMLElement, opts: MascotOptions): void {
  const pose = opts.pose ?? "idle";
  const view = opts.view ?? "front";
  const key = `${pose}|${view}|${opts.scarf ?? "lacquer"}|${opts.title ?? ""}|${opts.animate ? 1 : 0}`;
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  el.className = `mascot mascot--${pose} mascot--${view}${opts.animate ? " is-animated" : ""}`;
  el.innerHTML = mascotSVG(opts);
}

function escapeXml(s: string): string {
  return s.replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]!);
}
