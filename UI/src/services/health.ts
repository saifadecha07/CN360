/**
 * Robot self-diagnostics from GET /health (Pi server, outside Protocol v1).
 *
 * The Pi reports what it can measure about itself: power (under-voltage now / since boot),
 * temperature, whether its camera server answers, which hardware it found, and damaged UI
 * files. Robots that don't serve /health (the mock, the RoverC bridge) are "unsupported":
 * the UI then shows nothing rather than guessing.
 */
import type { Store, HealthProblem } from "../app/store";

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** /health lives on the robot's origin: derive it from the WebSocket URL (ws→http, wss→https). */
export function healthUrlFor(wsUrl: string): string {
  try {
    const u = new URL(wsUrl);
    u.protocol = u.protocol === "wss:" ? "https:" : "http:";
    u.pathname = "/health";
    u.search = "";
    return u.toString();
  } catch {
    return "/health";
  }
}

const asList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const asNum = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function asProblems(v: unknown): HealthProblem[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((p): HealthProblem[] => {
    if (!p || typeof p !== "object") return [];
    const { level, code, text } = p as Record<string, unknown>;
    if ((level !== "err" && level !== "warn") || typeof code !== "string" || typeof text !== "string") return [];
    return [{ level, code, text }];
  }).slice(0, 8);
}

export class HealthMonitor {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;

  constructor(
    private store: Store,
    private url: string,
    private fetchImpl: FetchLike = (u, i) => fetch(u, i),
    private everyMs = 3000,
  ) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    void this.poll();
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  async poll(): Promise<void> {
    try {
      const res = await this.fetchImpl(this.url, { cache: "no-store" });
      const isJson = (res.headers.get("content-type") ?? "").includes("application/json");
      if (!res.ok || !isJson) {
        this.store.patch("health", { state: "unsupported", problems: [], at: Date.now() });
      } else {
        const j = (await res.json()) as Record<string, unknown>;
        const power = j.power && typeof j.power === "object" ? j.power as Record<string, unknown> : null;
        const hw = j.hardware && typeof j.hardware === "object" ? j.hardware as Record<string, unknown> : {};
        this.store.patch("health", {
          state: "ok",
          at: Date.now(),
          problems: asProblems(j.problems),
          power: power ? { now: asList(power.now), sinceBoot: asList(power.since_boot) } : null,
          tempC: asNum(j.temp_c),
          uptimeS: asNum(j.uptime_s),
          camera: j.camera === "up" || j.camera === "down" ? j.camera : "unknown",
          hardware: { pantilt: hw.pantilt === true, light: hw.light === true, drive: hw.drive === true },
        });
      }
    } catch {
      // Network-level failure: the robot (or its Wi-Fi) is gone. Keep the last known problems visible.
      this.store.patch("health", { state: "unreachable", at: Date.now() });
    }
    if (this.running) this.timer = setTimeout(() => void this.poll(), this.everyMs);
  }
}

/** The single most important health line for a banner, or null when there is nothing to say. */
export function topProblem(h: Store["state"]["health"]): HealthProblem | null {
  if (h.state === "unreachable" && h.at !== null) {
    return { level: "err", code: "unreachable", text: "Robot not answering — check its power and Wi-Fi. Driving is stopped by the robot's failsafe." };
  }
  if (h.state !== "ok") return null;
  return h.problems[0] ?? null;
}
