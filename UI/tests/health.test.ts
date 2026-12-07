import { describe, it, expect, vi, afterEach } from "vitest";
import { Store } from "../src/app/store";
import { HealthMonitor, healthUrlFor, topProblem } from "../src/services/health";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("healthUrlFor", () => {
  it("derives /health from the robot WebSocket URL", () => {
    expect(healthUrlFor("ws://10.10.41.63:8080/ws")).toBe("http://10.10.41.63:8080/health");
    expect(healthUrlFor("wss://raspi.local:8443/ws")).toBe("https://raspi.local:8443/health");
  });
});

describe("HealthMonitor", () => {
  afterEach(() => vi.useRealTimers());

  it("stores what the Pi reports", async () => {
    const store = new Store();
    const m = new HealthMonitor(store, "/health", async () => json({
      power: { now: [], since_boot: ["under_voltage", "throttled"] },
      temp_c: 51.2, uptime_s: 300, camera: "up",
      hardware: { pantilt: true, light: true, drive: false },
      problems: [{ level: "warn", code: "under_voltage_seen", text: "Under-voltage happened since boot" }],
    }));
    await m.poll();
    const h = store.state.health;
    expect(h.state).toBe("ok");
    expect(h.power).toEqual({ now: [], sinceBoot: ["under_voltage", "throttled"] });
    expect(h.hardware).toEqual({ pantilt: true, light: true, drive: false });
    expect(topProblem(h)?.code).toBe("under_voltage_seen");
  });

  it("drops malformed problems instead of trusting them", async () => {
    const store = new Store();
    const m = new HealthMonitor(store, "/health", async () => json({
      problems: [{ level: "panic", code: "x", text: "y" }, { level: "err", code: 3, text: "z" }, "nope"],
      camera: "sideways",
    }));
    await m.poll();
    expect(store.state.health.problems).toEqual([]);
    expect(store.state.health.camera).toBe("unknown");
  });

  it("treats a robot without /health (mock, bridge) as unsupported, with no banner", async () => {
    const store = new Store();
    const m = new HealthMonitor(store, "/health", async () => new Response("no", { status: 404, headers: { "Content-Type": "text/plain" } }));
    await m.poll();
    expect(store.state.health.state).toBe("unsupported");
    expect(topProblem(store.state.health)).toBeNull();
  });

  it("raises an error banner when the robot stops answering", async () => {
    const store = new Store();
    const m = new HealthMonitor(store, "/health", async () => { throw new TypeError("Failed to fetch"); });
    await m.poll();
    expect(store.state.health.state).toBe("unreachable");
    expect(topProblem(store.state.health)).toMatchObject({ level: "err", code: "unreachable" });
  });

  it("keeps polling until stopped", async () => {
    vi.useFakeTimers();
    const store = new Store();
    const f = vi.fn(async () => json({ problems: [] }));
    const m = new HealthMonitor(store, "/health", f, 3000);
    m.start();
    await vi.advanceTimersByTimeAsync(6100);
    expect(f).toHaveBeenCalledTimes(3);
    m.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(f).toHaveBeenCalledTimes(3);
  });
});
