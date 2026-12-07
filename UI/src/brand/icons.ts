/**
 * VEIL line icons: 24 px grid, 1.6 stroke, round caps, currentColor.
 * Thin and geometric so they sit with the Prajam Yam / lattice motifs.
 */

const PATHS = {
  command: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><path d="M17 13.5 L20.5 17 L17 20.5 L13.5 17 Z"/>',
  explorer: '<path d="M12 3 L20 7.5 V16.5 L12 21 L4 16.5 V7.5 Z"/><path d="M4 7.5 L12 12 L20 7.5 M12 12 V21"/>',
  live: '<path d="M3 9 a3 3 0 0 1 3 -3 h12 a3 3 0 0 1 3 3 v5 a3 3 0 0 1 -3 3 h-3 l-1.5 -2.5 h-3 L9 17 H6 a3 3 0 0 1 -3 -3 Z"/><circle cx="8.5" cy="11.5" r="1.6"/><circle cx="15.5" cy="11.5" r="1.6"/>',
  preview: '<circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="8.5" ry="3.5"/><path d="M12 3.5 V20.5"/>',
  camera: '<rect x="3" y="6.5" width="13" height="11" rx="2.5"/><path d="M16 10 L21 7.5 V16.5 L16 14"/>',
  bench: '<path d="M5 4 V20 M12 4 V20 M19 4 V20"/><rect x="3" y="7" width="4" height="3" rx="1"/><rect x="10" y="14" width="4" height="3" rx="1"/><rect x="17" y="9" width="4" height="3" rx="1"/>',
  report: '<path d="M6 3.5 h8 l4 4 V20.5 H6 Z"/><path d="M14 3.5 V7.5 H18 M9 12 h6 M9 15.5 h6"/>',
  brand: '<path d="M12 3 L21 12 L12 21 L3 12 Z"/><circle cx="12" cy="9.5" r="2.5"/><circle cx="12" cy="14.5" r="2.5"/><circle cx="9.5" cy="12" r="2.5"/><circle cx="14.5" cy="12" r="2.5"/>',
  arrow: '<path d="M5 12 H19 M13 6 L19 12 L13 18"/>',
  vr: '<path d="M3 9 a3 3 0 0 1 3 -3 h12 a3 3 0 0 1 3 3 v5 a3 3 0 0 1 -3 3 h-3 l-1.5 -2.5 h-3 L9 17 H6 a3 3 0 0 1 -3 -3 Z"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="3"/>',
  download: '<path d="M12 4 V15 M7 10.5 L12 15.5 L17 10.5 M5 19.5 H19"/>',
} as const;

export type IconName = keyof typeof PATHS;

export function iconSVG(name: IconName, size = 20): string {
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${PATHS[name]}</svg>`;
}

export function icon(name: IconName, size = 20): HTMLElement {
  const s = document.createElement("span");
  s.className = "icon-wrap";
  s.innerHTML = iconSVG(name, size);
  return s;
}
