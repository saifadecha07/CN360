import { describe, it, expect } from "vitest";
import { Store } from "../src/app/store";
import { SessionLog } from "../src/services/sessionLog";

function setup() {
  let t = 1000;
  const clock = () => t;
  const store = new Store();
  const log = new SessionLog(clock);
  log.attach(store);
  return { store, log, advance: (ms: number) => { t += ms; } };
}

describe("SessionLog", () => {
  it("records link transitions with the robot's own identity", () => {
    const { store, log } = setup();
    store.patch("link", { state: "connecting" });
    store.patch("link", { state: "connected", source: "mock", serverVersion: "mock-1" });
    expect(log.events.map((e) => e.text)).toEqual(["Connected · simulated robot · mock-1"]);
  });

  it("logs a source change on an open link (HELLO after connect)", () => {
    const { store, log } = setup();
    store.patch("link", { state: "connected" });
    store.patch("link", { source: "hardware" });
    expect(log.events.map((e) => e.text)).toEqual(["Connected · source unverified", "Connected · hardware"]);
  });

  it("measures connected and live time from real events only", () => {
    const { store, log, advance } = setup();
    store.patch("link", { state: "connected", source: "hardware" });
    advance(5000);
    store.patch("video", { state: "live" });
    advance(2000);
    store.patch("video", { state: "reconnecting" });
    advance(1000);
    store.patch("link", { state: "error", error: "closed" });
    advance(4000);
    const sum = log.summary();
    expect(sum.connectedMs).toBe(8000);
    expect(sum.videoLiveMs).toBe(2000);
    expect(sum.durationMs).toBe(12000);
    expect(sum.source).toBe("hardware");
    expect(sum.errors).toBe(1);
  });

  it("records operator-confirmed tests, arming and health problems", () => {
    const { store, log } = setup();
    store.setTest("pantilt", { status: "acknowledged", detail: "ack" });
    store.setTest("pantilt", { status: "passed", detail: "ok" });
    store.patch("control", { driveArmed: true });
    store.patch("control", { driveArmed: false });
    store.patch("health", { state: "ok", problems: [{ level: "err", code: "under_voltage", text: "Under-voltage now" }] });
    store.patch("health", { problems: [] });
    expect(log.events.map((e) => e.text)).toEqual([
      "Pan / tilt acknowledged by robot · awaiting operator",
      "Pan / tilt verified by operator",
      "Driving armed",
      "Driving disarmed",
      "Under-voltage now",
      "Cleared · Under-voltage now",
    ]);
    expect(log.summary().armedCount).toBe(1);
  });

  it("exports exactly what the timeline holds", () => {
    const { store, log } = setup();
    store.patch("control", { lightOn: true });
    const out = log.toJSON();
    expect(out.app).toBe("VEIL session report v1");
    expect(out.events).toHaveLength(1);
    expect(out.summary.source).toBe("never connected");
  });

  it("logs a repeated video outcome once while the stream keeps retrying", () => {
    const { store, log } = setup();
    for (let i = 0; i < 3; i++) {
      store.patch("video", { state: "connecting" });
      store.patch("video", { state: "offline", error: "Camera is not publishing" });
    }
    store.patch("video", { state: "live" });
    store.patch("video", { state: "offline", error: "Camera is not publishing" });
    expect(log.events.map((e) => e.text)).toEqual([
      "Video offline · Camera is not publishing",
      "Video live",
      "Video offline · Camera is not publishing",
    ]);
  });

  it("caps memory", () => {
    const log = new SessionLog(() => 0, 3);
    for (let i = 0; i < 5; i++) log.add("note", "info", `n${i}`);
    expect(log.events.map((e) => e.text)).toEqual(["n2", "n3", "n4"]);
  });
});
