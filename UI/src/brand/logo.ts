/**
 * The VEIL mark: a "V" folded like fabric — one solid wing, one lighter wing that
 * passes behind it, the way a veil (or a scarf in the wind) overlaps itself.
 */
export function veilMarkSVG(size = 28, color = "currentColor"): string {
  return `<svg class="veil-mark" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true" focusable="false">` +
    `<path d="M2 5 H9.5 L17.6 22.5 L15.3 27.5 Z" fill="${color}"/>` +
    `<path d="M23 5 H30 L16.6 27.5 L13.6 21.6 Z" fill="${color}" opacity="0.45"/>` +
    `</svg>`;
}

/** Mark + wordmark lockup. */
export function veilLockup(cls = "lockup"): HTMLElement {
  const el = document.createElement("span");
  el.className = cls;
  el.innerHTML = `${veilMarkSVG()}<span class="lockup__word">VEIL</span>`;
  return el;
}
