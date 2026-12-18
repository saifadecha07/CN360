import { describe, expect, it } from "vitest";
import { companionAdvice } from "../src/cockpit/companionAdvice";
import { Store } from "../src/app/store";
import { resolveEmbodimentReadout } from "../src/cockpit/embodimentStates";
import { CockpitController } from "../src/cockpit/safetyController";
import { CommandLoop } from "../src/services/commandLoop";
import { RobotLink } from "../src/services/transport";
import { FakeWebSocket } from "./fakes";

function setup(source: "mock" | "hardware" = "hardware") {
  FakeWebSocket.instances = [];
  const store = new Store();
  const link = new RobotLink(store, "ws://x/ws", FakeWebSocket as unknown as new (u: string) => WebSocket);
  const loop = new CommandLoop(store, link);
  const ctrl = new CockpitController(store, link, loop);
  link.start();
  const ws = FakeWebSocket.last();
  ws.open();
  ws.receive(`HELLO,1,${source},test/1.0`);
  ctrl.setMode("VEIL");
  return { store, ctrl, ws };
}

describe("resolveEmbodimentReadout", () => {
  it("enters INITIALIZING while video is connecting on hardware", () => {
    const { store, ctrl } = setup("hardware");
    store.patch("video", { state: "connecting" });
    const readout = resolveEmbodimentReadout(ctrl.snapshot(), store.state, false);
    expect(readout.perceptionPhase).toBe("initializing");
    expect(readout.hardwareKind).toBe("hardware");
    expect(readout.subsystems.jointsAndDepth.state).toBe("unavailable");
  });

  it("reports PERCEPTION_ACTIVE only when real decoded video frames exist", () => {
    const { store, ctrl } = setup("hardware");
    store.patch("video", { state: "live", blocked: false });
    expect(resolveEmbodimentReadout(ctrl.snapshot(), store.state, false).perceptionPhase).toBe("initializing");

    const active = resolveEmbodimentReadout(ctrl.snapshot(), store.state, true);
    expect(active.perceptionPhase).toBe("perception_active");
    expect(active.subsystems.optics.state).toBe("active");
  });

  it("reports CAMERA_UNAVAILABLE honestly in mock simulation and offline hardware states", () => {
    const sim = setup("mock");
    sim.store.patch("video", { state: "offline" });
    const simReadout = resolveEmbodimentReadout(sim.ctrl.snapshot(), sim.store.state, false);
    expect(simReadout.perceptionPhase).toBe("camera_unavailable");
    expect(simReadout.hardwareKind).toBe("simulated");
    expect(simReadout.canRetryCamera).toBe(false);
    expect(simReadout.subline).toBe("Camera unavailable in simulation");

    const hw = setup("hardware");
    hw.store.patch("video", { state: "offline", error: "Camera is not publishing" });
    const hwReadout = resolveEmbodimentReadout(hw.ctrl.snapshot(), hw.store.state, false);
    expect(hwReadout.perceptionPhase).toBe("camera_unavailable");
    expect(hwReadout.canRetryCamera).toBe(true);
    expect(hwReadout.subline).toBe("Camera offline");
  });

  it("never fabricates battery when Pi reports 0.00 V and switches to EMBODIED_ACTIVE during XR follow", () => {
    const { store, ctrl, ws } = setup("hardware");
    ws.receive("STATUS,2,0.00,0");
    store.patch("health", {
      state: "ok",
      camera: "up",
      hardware: { pantilt: true, light: true, drive: true },
    });
    store.patch("video", { state: "live" });

    const standby = resolveEmbodimentReadout(ctrl.snapshot(), store.state, true);
    expect(standby.subsystems.battery.label).toBe("UNMEASURED");
    expect(standby.embodimentPhase).toBe("standby");

    ctrl.onXRChange(true);
    ctrl.onXRTrackingState("tracking", "visible");
    ctrl.setMode("VEIL");
    ctrl.beginHeadFollow();
    const embodied = resolveEmbodimentReadout(ctrl.snapshot(), store.state, true);
    expect(embodied.embodimentPhase).toBe("embodied_active");
    expect(embodied.subsystems.tiltServo.state).toBe("active");

    // Recenter keeps following; pausing returns to standby without leaving VR.
    ctrl.recenterView();
    expect(resolveEmbodimentReadout(ctrl.snapshot(), store.state, true).embodimentPhase).toBe("embodied_active");
    ctrl.endHeadFollow();
    const paused = resolveEmbodimentReadout(ctrl.snapshot(), store.state, true);
    expect(paused.embodimentPhase).toBe("standby");
    expect(paused.subsystems.tiltServo.state).toBe("available");

    // Triggering E-STOP enters FAULT embodiment state even while hardware was active.
    ctrl.emergencyStop();
    const faulted = resolveEmbodimentReadout(ctrl.snapshot(), store.state, true);
    expect(faulted.embodimentPhase).toBe("fault");
  });
});

describe("companion advice", () => {
  it("waits for decoded frames and prioritizes a latched stop over camera guidance", () => {
    const { store, ctrl } = setup();
    store.patch("video", { state: "live", blocked: false });
    expect(companionAdvice(ctrl.snapshot(), store.state, false).mood).toBe("thinking");
    expect(companionAdvice(ctrl.snapshot(), store.state, true).mood).toBe("focused");
    ctrl.emergencyStop();
    expect(companionAdvice(ctrl.snapshot(), store.state, true).mood).toBe("alert");
  });

  it("reports simulation separately from a hardware camera fault", () => {
    for (const source of ["mock", "hardware"] as const) {
      const { store, ctrl } = setup(source);
      store.patch("video", { state: "offline" });
      expect(companionAdvice(ctrl.snapshot(), store.state, false).mood)
        .toBe(source === "mock" ? "curious" : "concerned");
    }
  });
});
