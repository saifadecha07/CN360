import { beforeEach, describe, expect, it } from "vitest";
import { Store } from "../src/app/store";
import { HeadTrackingMapper, resolvePanTiltCapability } from "../src/cockpit/headMapper";
import { CockpitController } from "../src/cockpit/safetyController";
import { TOUR_STOPS, TourController } from "../src/cockpit/tourGuide";
import { CommandLoop } from "../src/services/commandLoop";
import { RobotLink } from "../src/services/transport";
import { FakeWebSocket } from "./fakes";

describe("HeadTrackingMapper", () => {
  it("keeps following a turn past 180 degrees and through a full rotation", () => {
    const mapper = new HeadTrackingMapper({
      yawDeadzoneDeg: 2, pitchDeadzoneDeg: 1.5, smoothingHz: 10,
      yawLimits: { min: -90, max: 90 }, pitchLimits: { min: -30, max: 45 },
      continuousYaw: true,
    });
    for (const yaw of [90, 170, -170, -90, 0]) mapper.update({ yaw, pitch: 0, roll: 0 }, 0.1);
    for (let i = 0; i < 15; i++) mapper.update({ yaw: 0, pitch: 0, roll: 0 }, 0.1);
    expect(mapper.current.yaw).toBeCloseTo(360, 2);
  });

  it("computes relative head pose from recenter reference and clamps limits", () => {
    const mapper = new HeadTrackingMapper();
    mapper.update({ yaw: 90, pitch: 5, roll: 0 }, 0.05);
    mapper.recenter();

    // Facing 90° in world should now be 0° relative
    let pose = mapper.update({ yaw: 90, pitch: 0, roll: 0 }, 0.05);
    expect(Math.abs(pose.yaw)).toBeLessThan(0.1);

    // Turning 120° right from 90° (= -150° normalized) clamps to +90°
    for (let i = 0; i < 40; i++) {
      pose = mapper.update({ yaw: -150, pitch: -60, roll: 0 }, 0.05);
    }
    expect(pose.yaw).toBeGreaterThan(85);
    expect(pose.yaw).toBeLessThanOrEqual(90);
    expect(pose.pitch).toBeGreaterThanOrEqual(-30);
    expect(pose.pitch).toBeLessThan(0);
  });

  it("reports pan/tilt hardware capability honestly", () => {
    const store = new Store();
    expect(resolvePanTiltCapability(store.state)).toBe("unverified");

    store.patch("link", { source: "mock" });
    expect(resolvePanTiltCapability(store.state)).toBe("simulation");

    store.patch("link", { source: "hardware" });
    store.patch("health", { state: "ok", hardware: { pantilt: false, light: true, drive: true } });
    expect(resolvePanTiltCapability(store.state)).toBe("base-yaw-only");

    store.patch("health", { state: "ok", hardware: { pantilt: true, light: true, drive: true } });
    expect(resolvePanTiltCapability(store.state)).toBe("hardware-tilt-base-yaw");
  });
});

describe("CockpitController & SafetyController", () => {
  let store: Store;
  let link: RobotLink;
  let loop: CommandLoop;
  let ctrl: CockpitController;
  let ws: FakeWebSocket;

  beforeEach(() => {
    FakeWebSocket.instances = [];
    store = new Store();
    link = new RobotLink(store, "ws://x/ws", FakeWebSocket as unknown as new (u: string) => WebSocket);
    loop = new CommandLoop(store, link);
    ctrl = new CockpitController(store, link, loop);
    link.start();
    ws = FakeWebSocket.last();
    ws.open();
    ws.receive("HELLO,1,mock,test/1.0");
  });

  it("labels desktop simulation honestly and never claims PICO 4 connected on PC", () => {
    const snap = ctrl.snapshot();
    expect(snap.runtime).toBe("desktop-sim");
    expect(snap.runtimeLabel).toBe("DESKTOP SIMULATION");
    expect(snap.mode).toBe("DRIVE");
  });

  it("keeps head tracking decoupled in DRIVE mode and links it in VEIL mode", () => {
    ctrl.onHeadPose({ yaw: 45, pitch: 15, roll: 0 }, 0.05);
    expect(store.state.control.headLink).toBe(false);
    expect(store.state.control.head).toEqual({ yaw: 0, pitch: 0, roll: 0 });

    ctrl.setMode("VEIL");
    expect(ctrl.mode).toBe("VEIL");
    expect(store.state.control.headLink).toBe(true);
    expect(store.state.control.head.pitch).toBe(20);
    loop.tick();
    expect(ws.sent).toContainEqual(expect.stringMatching(/^HEAD,\d+,0\.0,20\.0,0\.0$/));

    // Turning head further right in VEIL mode drives head pose
    for (let i = 0; i < 20; i++) {
      ctrl.onHeadPose({ yaw: 75, pitch: 20, roll: 0 }, 0.05);
    }
    expect(store.state.control.head.yaw).toBeGreaterThan(20);
    expect(store.state.control.head.pitch).toBeCloseTo(23.5, 1);
    ctrl.recenterView();
    expect(store.state.control.head.pitch).toBe(20);

    // Switching back to DRIVE drops headLink immediately
    ctrl.setMode("DRIVE");
    expect(store.state.control.headLink).toBe(false);
  });

  it("uses the release pose as neutral after turning the head during manual driving", () => {
    ctrl.setMode("VEIL");
    ctrl.setDriveInput(0.65, 0, true);
    const releasePose = { yaw: 100, pitch: -15, roll: 0 };
    ctrl.onHeadPose(releasePose, 0.05);
    ctrl.releaseDrive();
    ctrl.onHeadPose(releasePose, 0.05);
    expect(store.state.control.head).toEqual({ yaw: 0, pitch: 20, roll: 0 });
    ctrl.onHeadPose({ ...releasePose, yaw: 120 }, 0.05);
    expect(store.state.control.head.yaw).toBeGreaterThan(0);
  });

  it("latches Emergency Stop, sends immediate zero DRIVE, and blocks motion until reset", () => {
    ctrl.setDriveInput(0.65, 0, true);
    loop.tick(0);
    expect(ws.sent.at(-1)).toMatch(/^DRIVE,\d+,0\.65,0\.00,1$/);

    ctrl.emergencyStop();
    expect(ctrl.estopLatched).toBe(true);
    expect(ctrl.mode).toBe("DRIVE");
    expect(store.state.control.driveArmed).toBe(false);
    expect(ws.sent.at(-1)).toMatch(/^DRIVE,\d+,0\.00,0\.00,1$/);

    // Attempts to drive or enter VEIL while latched are rejected
    ctrl.setDriveInput(0.65, 0, true);
    ctrl.setMode("VEIL");
    expect(store.state.control.driveArmed).toBe(false);
    expect(ctrl.mode).toBe("DRIVE");

    // Resetting E-STOP restores ability to drive
    ctrl.resetEmergencyStop();
    expect(ctrl.estopLatched).toBe(false);
    ctrl.setDriveInput(0.65, 0, true);
    expect(store.state.control.driveArmed).toBe(true);
  });

  it("enters safe state when XR session ends", () => {
    ctrl.onXRChange(true);
    ctrl.setMode("VEIL");
    ctrl.setDriveInput(0.5, 0, true);
    ctrl.onXRChange(false);
    expect(ctrl.mode).toBe("DRIVE");
    expect(store.state.control.headLink).toBe(false);
    expect(store.state.control.driveArmed).toBe(false);
  });

  it("sends tilt only and respects the Pi servo limits", () => {
    ctrl.nudgeCamera(10);
    expect(store.state.control.headLink).toBe(false);
    expect(ctrl.manualCamera).toEqual({ yaw: 0, pitch: 10 });
    expect(ws.sent.at(-1)).toMatch(/^HEAD,\d+,0\.0,10\.0,0\.0$/);
    ctrl.nudgeCamera(-200);
    expect(ctrl.manualCamera.pitch).toBe(-30);
    ctrl.nudgeCamera(200);
    expect(ctrl.manualCamera.pitch).toBe(45);
  });

  it("supports normalStop without latching E-STOP and toggles the Pi light", () => {
    ctrl.setMode("VEIL");
    ctrl.setDriveInput(0.65, 0, true);
    ctrl.normalStop();
    expect(ctrl.estopLatched).toBe(false);
    expect(ctrl.mode).toBe("DRIVE");
    expect(store.state.control.driveArmed).toBe(false);
    expect(ws.sent.at(-1)).toMatch(/^DRIVE,\d+,0\.00,0\.00,1$/);

    ctrl.toggleLight();
    loop.tick();
    expect(store.state.control.lightOn).toBe(true);
    expect(ws.sent.at(-1)).toMatch(/^LIGHT,\d+,60$/);
    ctrl.toggleLight();
    loop.tick();
    expect(ws.sent.at(-1)).toMatch(/^LIGHT,\d+,0$/);
  });
});

describe("TourController & VR Control Guide", () => {
  it("steps through all 7 cockpit stations and auto-shows controls guide at vr-controls stop", () => {
    const tour = new TourController();
    expect(tour.tourActive).toBe(false);
    expect(tour.showControlsGuide).toBe(false);

    tour.startTour(0);
    expect(tour.tourActive).toBe(true);
    expect(tour.currentStop?.id).toBe(TOUR_STOPS[0].id);

    // Advance to vr-controls stop
    while (tour.currentStop?.id !== "vr-controls") {
      tour.nextStep();
    }
    expect(tour.showControlsGuide).toBe(true);

    tour.prevStep();
    expect(tour.currentStop?.id).toBe("right-camera");

    tour.stopTour();
    expect(tour.tourActive).toBe(false);

    tour.toggleControlsGuide();
    expect(tour.showControlsGuide).toBe(false);
  });
});
