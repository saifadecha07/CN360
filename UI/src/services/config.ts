/**
 * Endpoint configuration. Defaults follow WORKING_PROCESS.md §2.3: the web app,
 * WebSocket (/ws) and MediaMTX WHEP (/cam/whep) share the page's origin.
 * Override for development with ?robot=host:port or ?whep=<url>; overrides
 * persist in localStorage. No credentials are ever stored here.
 */

const KEY = "veil.endpoints";
const TOKEN_KEY = "veil.bridgeToken";

/** explicit = the operator pointed VEIL at a specific robot/WHEP URL, so never use the remote (VPS) path. */
export interface Endpoints { wsUrl: string; whepUrl: string; explicit: boolean; wsProtocols: string[] }

function safeStorage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

function safeSession(): Storage | null {
  try { return window.sessionStorage; } catch { return null; }
}

/** Bridge tokens are hex/base64url; anything else must not reach a Sec-WebSocket-Protocol header. */
function readToken(value: string | null): string | null {
  return value && /^[A-Za-z0-9._~-]{24,128}$/.test(value) ? value : null;
}

export function resolveEndpoints(loc: Location = window.location): Endpoints {
  const params = new URLSearchParams(loc.search);
  const secure = loc.protocol === "https:";
  let saved: Partial<Endpoints> = {};
  try { saved = JSON.parse(safeStorage()?.getItem(KEY) ?? "{}"); } catch { /* ignore */ }

  const robot = params.get("robot");
  const whep = params.get("whep");
  const wsUrl = robot
    ? `${secure ? "wss" : "ws"}://${robot}/ws`
    : saved.wsUrl ?? `${secure ? "wss" : "ws"}://${loc.host}/ws`;
  const whepUrl = whep ?? saved.whepUrl ?? `${loc.origin}/cam/whep`;

  let token: string | null = null;
  let tokenKey = "";
  try { tokenKey = `${TOKEN_KEY}:${new URL(wsUrl).host}`; } catch { /* invalid ?robot= */ }
  if (tokenKey) {
    token = readToken(params.get("token")) ?? readToken(safeSession()?.getItem(tokenKey) ?? null);
    if (token) {
      try { safeSession()?.setItem(tokenKey, token); } catch { /* ignore */ }
    }
    if (params.has("token")) {
      // Keep the token out of history, screenshots and shared links; it stays in sessionStorage for reloads.
      params.delete("token");
      const qs = params.toString();
      try {
        window.history.replaceState(null, "", `${loc.pathname}${qs ? `?${qs}` : ""}${loc.hash}`);
      } catch { /* ignore */ }
    }
  }

  if (robot || whep) {
    try { safeStorage()?.setItem(KEY, JSON.stringify({ wsUrl, whepUrl })); } catch { /* ignore */ }
  }
  return {
    wsUrl,
    whepUrl,
    explicit: Boolean(robot || whep || saved.whepUrl),
    wsProtocols: token ? ["veil-v1", `veil-token.${token}`] : [],
  };
}

export function resetEndpoints(): void {
  try { safeStorage()?.removeItem(KEY); } catch { /* ignore */ }
}
