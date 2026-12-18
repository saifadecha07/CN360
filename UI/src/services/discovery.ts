import { resolveEndpoints } from "./config";
import { parseInbound } from "./protocol";

export interface RobotEndpoint {
  name: string;
  wsUrl: string;
  whepUrl: string;
  protocols: string[];
  remoteVideo: boolean;
}

export interface FoundRobot extends RobotEndpoint {
  source: "mock" | "hardware" | "unknown";
}

export type DiscoveryResult =
  | { state: "available"; robot: FoundRobot }
  | { state: "busy"; name: string }
  | { state: "not-ready"; name: string; reason: string };

export function isLauncherHost(hostname: string): boolean {
  return hostname === "home.veil.tttracker.space" || hostname.endsWith(".vercel.app");
}

export function robotEndpoints(): RobotEndpoint[] {
  const saved = resolveEndpoints();
  const page = new URL(location.href);
  const configured = new URLSearchParams(page.search).has("robot") ||
    new URL(saved.wsUrl).host !== page.host;
  const customVideo = saved.whepUrl !== new URL("/cam/whep", page).href;
  const sameOrigin: RobotEndpoint = {
    name: "CN360",
    wsUrl: saved.wsUrl,
    whepUrl: saved.whepUrl,
    protocols: saved.wsProtocols,
    remoteVideo: !customVideo && page.protocol === "https:",
  };
  if (configured) return [sameOrigin];

  const hosted = isLauncherHost(page.hostname);
  // On HTTPS (Vercel / PICO Browser), plain ws:// is blocked as mixed content.
  // Probe WSS endpoints (:8443 on Pi, 192.168.4.1 fallback when .local mDNS is unavailable on Android/PICO OS).
  const defaults = hosted
    ? (page.protocol === "https:"
      ? "https://veil.local:8443,https://192.168.4.1:8443,https://veil.local:8765"
      : "http://veil.local:8080,http://veil.local:8765")
    : "";
  const origins = import.meta.env.VITE_VEIL_ROBOTS || defaults;
  return [...(hosted ? [] : [sameOrigin]), ...origins.split(",").flatMap((entry: string) => {
    try {
      const origin = new URL(entry.trim());
      if (!["http:", "https:"].includes(origin.protocol) || origin.host === page.host || origin.username || origin.password) return [];
      const ws = new URL("/ws", origin);
      ws.protocol = origin.protocol === "https:" ? "wss:" : "ws:";
      return [{
        name: origin.hostname.replace(/\.local$/, "").toUpperCase(),
        wsUrl: ws.href,
        whepUrl: customVideo ? saved.whepUrl : new URL("/cam/whep", origin).href,
        protocols: [],
        remoteVideo: false,
      }];
    } catch { return []; }
  })].filter((robot, index, all) => all.findIndex((item) => item.wsUrl === robot.wsUrl) === index);
}

/** Listen for a verified robot handshake. Discovery never sends drive commands. */
export function probeRobot(endpoint: RobotEndpoint, signal: AbortSignal): Promise<DiscoveryResult | null> {
  return new Promise((resolve) => {
    if (signal.aborted) { resolve(null); return; }
    let socket: WebSocket;
    try { socket = new WebSocket(endpoint.wsUrl, endpoint.protocols); }
    catch { resolve(null); return; }

    let result: DiscoveryResult | null = null;
    let settled = false;
    let releaseTimer = 0;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(releaseTimer);
      signal.removeEventListener("abort", finish);
      socket.onmessage = socket.onclose = null;
      socket.close();
      resolve(signal.aborted ? null : result);
    };
    const timer = window.setTimeout(finish, 8000);
    signal.addEventListener("abort", finish, { once: true });
    socket.onclose = (event) => {
      if (!result && event.code === 1013 && event.reason === "Another operator is already connected") {
        result = { state: "busy", name: endpoint.name };
      } else if (!result && event.code === 1012) {
        result = { state: "not-ready", name: endpoint.name, reason: event.reason || "RoverC not ready" };
      }
      finish();
    };
    socket.onmessage = ({ data }) => {
      const message = parseInbound(data);
      if (message?.type !== "HELLO" || result) return;
      result = { state: "available", robot: { ...endpoint, source: message.source } };
      socket.close(1000);
      releaseTimer = window.setTimeout(finish, 600);
    };
  });
}
