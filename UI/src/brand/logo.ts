import { emblemPath, registerPath } from "./opticalPaths";

export function veilMarkSVG(size = 28, color = "currentColor"): string {
  return `<svg class="veil-mark" width="${size}" height="${size}" viewBox="0 0 60 60" aria-hidden="true" fill="${color}"><path d="${registerPath}"/><path d="${emblemPath}"/></svg>`;
}

/** Mark + wordmark lockup. */
export function veilLockup(cls = "lockup"): HTMLElement {
  const el = document.createElement("span");
  el.className = cls;
  el.innerHTML = `${veilMarkSVG()}<span class="lockup__word">VEIL</span>`;
  return el;
}
