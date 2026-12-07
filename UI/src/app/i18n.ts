/**
 * Interface language: English (default) or Thai.
 *
 * Scope: navigation, the Discover page, Lom's guidance, report headings and toasts.
 * Telemetry, protocol terms (DRIVE, STATUS, WebRTC…) and hardware names stay in English
 * so they match the robot docs, logs and the test bench's wire log.
 * The choice is a per-device convenience in localStorage; it falls back to English
 * whenever storage is unavailable.
 */
export type Lang = "en" | "th";

const KEY = "veil.lang";
let current: Lang = read();
const listeners = new Set<(l: Lang) => void>();

function read(): Lang {
  try {
    const v = globalThis.localStorage?.getItem(KEY);
    return v === "th" ? "th" : "en";
  } catch { return "en"; }
}

export function lang(): Lang { return current; }

export function setLang(l: Lang): void {
  if (l === current) return;
  current = l;
  try { globalThis.localStorage?.setItem(KEY, l); } catch { /* storage blocked: session only */ }
  applyDocumentLang();
  listeners.forEach((f) => f(l));
}

export function onLang(f: (l: Lang) => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

export function applyDocumentLang(doc: Document | undefined = globalThis.document): void {
  if (doc) doc.documentElement.lang = current;
}

/** Pick the string for the current language. */
export function tr(en: string, th: string): string { return current === "th" ? th : en; }

/** Test hook. */
export function _resetLang(l: Lang = "en"): void { current = l; listeners.clear(); }
