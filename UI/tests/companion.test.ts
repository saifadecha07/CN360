import { describe, it, expect } from "vitest";
import { initialState, type AppState } from "../src/app/store";
import { companionLine } from "../src/services/companion";
import type { Capabilities } from "../src/services/capabilities";

const caps: Capabilities = {
  webgl: true, secureContext: true, webxr: false, immersiveVr: false, webrtc: true, websocket: true,
  gamepad: true, fullscreen: true, reducedMotion: false, likelyPico: false,
};
const NOW = 1_000_000;

function connected(source: AppState["link"]["source"] = "hardware"): AppState {
  const s = initialState();
  return {
    ...s,
    link: { ...s.link, state: "connected", source },
    telemetry: { ...s.telemetry, batteryV: 7.4, lastStatusAt: NOW - 500 },
  };
}

describe("companionLine", () => {
  it("is cautious while connecting", () => {
    const s = initialState();
    s.link.state = "connecting";
    expect(companionLine(s, caps, NOW)).toMatchObject({ id: "connecting", pose: "think" });
  });

  it("warns when the robot is unreachable and repeats the real error", () => {
    const s = initialState();
    s.link = { ...s.link, state: "error", error: "WebSocket closed (1006)" };
    const line = companionLine(s, caps, NOW);
    expect(line.id).toBe("offline");
    expect(line.pose).toBe("warn");
    expect(line.text).toContain("WebSocket closed (1006).");
  });

  it("puts an armed drive ahead of everything else", () => {
    const s = connected();
    s.control = { ...s.control, driveArmed: true };
    s.link = { ...s.link, refusal: "busy" };
    expect(companionLine(s, caps, NOW).id).toBe("armed");
  });

  it("explains a busy robot without calling it an outage", () => {
    const s = initialState();
    s.link = { ...s.link, state: "error", refusal: "busy" };
    expect(companionLine(s, caps, NOW).id).toBe("busy");
  });

  it("points at the camera when video is the first blocker", () => {
    const s = connected();
    s.video = { ...s.video, state: "offline", error: "Camera is not publishing" };
    const line = companionLine(s, caps, NOW);
    expect(line.id).toBe("no-video");
    expect(line.action?.href).toBe("#/watch");
  });

  it("asks for the pan/tilt sweep once video is live", () => {
    const s = connected();
    s.video = { ...s.video, state: "live" };
    expect(companionLine(s, caps, NOW).id).toBe("pantilt");
  });

  it("celebrates only when every required check passes, and says when it is simulated", () => {
    const s = connected("mock");
    s.video = { ...s.video, state: "live" };
    s.tests = { ...s.tests, pantilt: { status: "passed", detail: "Confirmed by operator" } };
    const line = companionLine(s, caps, NOW);
    expect(line).toMatchObject({ id: "ready", pose: "success" });
    expect(line.text).toMatch(/simulated/i);
  });

  it("never contains a number the state does not hold", () => {
    const s = connected();
    s.video = { ...s.video, state: "live" };
    const line = companionLine(s, caps, NOW);
    expect(`${line.title} ${line.text}`).not.toMatch(/%|\d+\s?(ms|V)\b/);
  });
});
