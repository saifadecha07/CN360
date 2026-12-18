import { beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { Store } from "../src/app/store";
import { HeadTrackingMapper, resolvePanTiltCapability } from "../src/cockpit/headMapper";
import { drawHeaderBanner, drawMainFallback } from "../src/cockpit/panelRenderer";
import { CockpitController } from "../src/cockpit/safetyController";
import { DEVICE_GUIDES, TOUR_DEVICES, TourController, detectTourDevice } from "../src/cockpit/tourGuide";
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

    // Turning 120° right from 90° (= -150° normalized) clamps to the ±80° pan servo
    for (let i = 0; i < 40; i++) {
      pose = mapper.update({ yaw: -150, pitch: -120, roll: 0 }, 0.05);
    }
    expect(pose.yaw).toBeGreaterThan(75);
    expect(pose.yaw).toBeLessThanOrEqual(80);
    expect(pose.pitch).toBeGreaterThanOrEqual(-80);
    expect(pose.pitch).toBeLessThan(-75);
  });

  it("reports pan/tilt hardware capability honestly", () => {
    const store = new Store();
    expect(resolvePanTiltCapability(store.state)).toBe("unverified");

    store.patch("link", { source: "mock" });
    expect(resolvePanTiltCapability(store.state)).toBe("simulation");

    store.patch("link", { source: "hardware" });
    store.patch("health", { state: "ok", hardware: { pantilt: false, light: true, drive: true } });
    expect(resolvePanTiltCapability(store.state)).toBe("no-pan-tilt");

    store.patch("health", { state: "ok", hardware: { pantilt: true, light: true, drive: true } });
    expect(resolvePanTiltCapability(store.state)).toBe("hardware-pan-tilt");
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

  it("opens VEIL without motion on desktop and auto-follows the head in tracked XR", () => {
    ctrl.onHeadPose({ yaw: 45, pitch: 15, roll: 0 }, 0.05);
    ctrl.setMode("VEIL");
    ctrl.beginHeadFollow(); // Desktop cannot engage the mapping.
    ctrl.onHeadPose({ yaw: 55, pitch: 16, roll: 0 }, 0.05);
    loop.tick();
    expect(ctrl.mode).toBe("VEIL");
    expect(store.state.control.headLink).toBe(false);
    expect(ws.sent).toEqual([]);

    ctrl.onXRChange(true);
    ctrl.onXRTrackingState("tracking", "visible");
    // The first tracked pose becomes "forward" and the robot head follows.
    ctrl.onHeadPose({ yaw: 45, pitch: 0, roll: 0 }, 0.05);
    expect(store.state.control.headLink).toBe(true);
    for (let i = 0; i < 30; i++) ctrl.onHeadPose({ yaw: 75, pitch: 20, roll: 0 }, 0.05);
    expect(store.state.control.head.yaw).toBeCloseTo(28, 0);
    expect(store.state.control.head.pitch).toBeCloseTo(18.5, 0);
    loop.tick();
    expect(ws.sent.at(-1)).toMatch(/^HEAD,\d+,2\d\.\d,1\d\.\d,0\.0$/);
    expect(ws.sent.some((m) => m.startsWith("DRIVE"))).toBe(false);

    ctrl.endHeadFollow();
    expect(ctrl.headFollowPaused).toBe(true);
    expect(store.state.control.headLink).toBe(false);
    const afterPause = ws.sent.length;
    ctrl.onHeadPose({ yaw: 100, pitch: 21, roll: 0 }, 0.05);
    loop.tick();
    expect(ws.sent).toHaveLength(afterPause);

    ctrl.toggleHeadFollow();
    ctrl.onHeadPose({ yaw: 100, pitch: 21, roll: 0 }, 0.05);
    expect(store.state.control.headLink).toBe(true);
  });

  it("drops the head on tracking loss, resumes on recovery, and keeps it while driving", () => {
    ctrl.setMode("VEIL");
    ctrl.onXRChange(true);
    ctrl.onXRTrackingState("tracking", "visible");
    ctrl.onHeadPose({ yaw: 0, pitch: 0, roll: 0 }, 0.05);
    expect(store.state.control.headLink).toBe(true);

    ctrl.onXRTrackingState("lost", "visible");
    expect(store.state.control.headLink).toBe(false);
    ctrl.onXRTrackingState("tracking", "visible");
    ctrl.onHeadPose({ yaw: 10, pitch: 0, roll: 0 }, 0.05);
    expect(store.state.control.headLink).toBe(true);

    ctrl.setDriveInput(0.65, 0, true);
    expect(store.state.control.driveArmed).toBe(true);
    expect(store.state.control.headLink).toBe(true);
    ctrl.releaseDrive();
    expect(store.state.control.driveArmed).toBe(false);
    expect(store.state.control.headLink).toBe(true);
  });

  it("expires head follow when the render frame stops renewing its lease", () => {
    const time = vi.spyOn(performance, "now").mockReturnValue(1000);
    try {
      ctrl.setMode("VEIL");
      ctrl.onXRChange(true);
      ctrl.onXRTrackingState("tracking", "visible");
      ctrl.beginHeadFollow();
      loop.tick();
      expect(store.state.control.headLink).toBe(true);
      time.mockReturnValue(1301);
      loop.tick();
      expect(store.state.control.headLink).toBe(false);
    } finally {
      time.mockRestore();
    }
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
    expect(ctrl.snapshot().xrSessionState).toBe("ended");
    expect(ctrl.snapshot().xrTrackingState).toBe("inactive");
  });

  it("reports XR session lifecycle, tracking state, and errors honestly", () => {
    expect(ctrl.snapshot().xrSessionState).toBe("idle");
    expect(ctrl.snapshot().xrTrackingState).toBe("inactive");

    ctrl.onXRSessionState("requesting");
    expect(ctrl.snapshot().xrSessionState).toBe("requesting");

    ctrl.onXRChange(true);
    ctrl.onXRTrackingState("tracking", "visible");
    expect(ctrl.snapshot().xrSessionState).toBe("active");
    expect(ctrl.snapshot().xrTrackingState).toBe("tracking");
    expect(ctrl.snapshot().xrVisibilityState).toBe("visible");

    ctrl.onXRTrackingState("limited", "visible-blurred");
    expect(ctrl.snapshot().xrTrackingState).toBe("limited");
    expect(ctrl.snapshot().xrVisibilityState).toBe("visible-blurred");

    ctrl.onXRSessionState("error", "WebXR permission denied");
    ctrl.onXRChange(false);
    expect(ctrl.snapshot().xrSessionState).toBe("error");
    expect(ctrl.snapshot().xrError).toBe("WebXR permission denied");
    expect(ctrl.snapshot().xrTrackingState).toBe("inactive");
  });

  it("recenter in desktop VEIL brings the real head back to straight ahead", () => {
    ctrl.setMode("VEIL");
    ctrl.setVeilCameraTarget(40, -20);
    expect(ws.sent.at(-1)).toMatch(/^HEAD,\d+,40\.0,-20\.0,0\.0$/);
    ctrl.recenterView();
    expect(store.state.control.head).toEqual({ yaw: 0, pitch: 0, roll: 0 });
    expect(ws.sent.at(-1)).toMatch(/^HEAD,\d+,0\.0,0\.0,0\.0$/);
  });

  it("nudges the robot head directly and respects the ±80° servo limits", () => {
    ctrl.nudgeCamera(10);
    expect(store.state.control.headLink).toBe(false);
    expect(ctrl.manualCamera).toEqual({ yaw: 0, pitch: 10 });
    expect(ws.sent.at(-1)).toMatch(/^HEAD,\d+,0\.0,10\.0,0\.0$/);
    ctrl.nudgeCamera(-200);
    expect(ctrl.manualCamera.pitch).toBe(-80);
    ctrl.nudgeCamera(200);
    expect(ctrl.manualCamera.pitch).toBe(80);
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
  it("switches lessons with the mode and finishes on the last step", () => {
    const tour = new TourController();
    tour.startTour();
    expect(tour.currentStop?.id).toBe("welcome");
    tour.nextStep();
    expect(tour.currentStop?.id).toBe("move");
    tour.nextStep();
    expect(tour.currentStop?.id).toBe("speed");
    tour.setMode("VEIL");
    expect(tour.currentStop?.id).toBe("vision");
    for (let i = 0; i < tour.totalSteps; i++) tour.nextStep();
    expect(tour.tourActive).toBe(false);
    expect(tour.showControlsGuide).toBe(false);
  });

  it("keeps a separate lesson list per device and restarts when the device changes", () => {
    const tour = new TourController();
    tour.startTour();
    tour.nextStep();
    expect(tour.stepIndex).toBe(1);
    tour.setDevice("xr");
    expect(tour.device).toBe("xr");
    expect(tour.deviceLabel).toBe("PICO 4 VR");
    expect(tour.stepIndex).toBe(0);
    expect(tour.currentStop?.id).toBe("welcome");
    const xrTexts: string[] = [];
    for (let i = 0; i < tour.totalSteps; i++) { xrTexts.push(tour.currentStop!.text); tour.nextStep(); }
    expect(xrTexts.join(" ")).toMatch(/Grip/);
    tour.startTour("touch");
    expect(tour.device).toBe("touch");
    expect(tour.tourActive).toBe(true);
    expect(tour.stepIndex).toBe(0);
  });

  it("gives every device a guide and lessons for both modes", () => {
    const tour = new TourController();
    for (const device of TOUR_DEVICES) {
      const guide = DEVICE_GUIDES[device];
      expect(guide.device).toBe(device);
      expect(guide.setup.length).toBeGreaterThan(0);
      expect(guide.controls.length).toBeGreaterThan(0);
      expect(guide.tips.length).toBeGreaterThan(0);
      tour.startTour(device);
      for (const mode of ["DRIVE", "VEIL"] as const) {
        tour.setMode(mode);
        expect(tour.totalSteps).toBeGreaterThan(2);
        expect(tour.currentStop?.id).toBe(mode === "DRIVE" ? "welcome" : "vision");
      }
      tour.setMode("DRIVE");
    }
  });

  it("detects the device with XR first, then gamepad, then touch", () => {
    expect(detectTourDevice({})).toBe("desktop");
    expect(detectTourDevice({ coarsePointer: true })).toBe("touch");
    expect(detectTourDevice({ coarsePointer: true, gamepadConnected: true })).toBe("gamepad");
    expect(detectTourDevice({ xrPresenting: true, gamepadConnected: true })).toBe("xr");
  });
});

describe("Stage 2.4 Console Orientation & Mode Identity Separation", () => {
  it("orients every DRIVE console deck normal toward the seated operator at (0,0,0)", () => {
    const decks: Array<{ name: string; pos: [number, number, number]; rx: number; ry: number }> = [
      { name: "centerDeck", pos: [0, -0.54, -0.77], rx: 0.42, ry: 0 },
      { name: "leftWing", pos: [-0.62, -0.545, -0.61], rx: 0.40, ry: 0.58 },
      { name: "rightWing", pos: [0.62, -0.545, -0.61], rx: 0.40, ry: -0.58 },
      { name: "testPod", pos: [0, -0.625, -0.46], rx: 0.48, ry: 0 },
    ];
    for (const d of decks) {
      const normal = new THREE.Vector3(0, 1, 0).applyEuler(new THREE.Euler(d.rx, d.ry, 0, "YXZ"));
      const toEye = new THREE.Vector3(-d.pos[0], -d.pos[1], -d.pos[2]).normalize();
      expect(normal.z, `${d.name} normal must point +Z toward operator`).toBeGreaterThan(0.30);
      expect(normal.dot(toEye), `${d.name} must face operator eye cleanly`).toBeGreaterThan(0.78);
    }
  });

  it("displays DRIVE identity on cockpit displays in DRIVE mode and never VEIL optical feed", () => {
    const store = new Store();
    const link = new RobotLink(store, "ws://x/ws", FakeWebSocket as unknown as new (u: string) => WebSocket);
    const loop = new CommandLoop(store, link);
    const ctrl = new CockpitController(store, link, loop);
    link.start();
    const ws = FakeWebSocket.last();
    ws.open();
    ws.receive("HELLO,1,mock,test/1.0");

    const texts: string[] = [];
    const fakeGrad = { addColorStop: vi.fn() };
    const ctx = {
      createRadialGradient: () => fakeGrad,
      createLinearGradient: () => fakeGrad,
      fillRect: vi.fn(),
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      arc: vi.fn(),
      arcTo: vi.fn(),
      closePath: vi.fn(),
      stroke: vi.fn(),
      fill: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      scale: vi.fn(),
      fillText: (txt: string) => { texts.push(txt); },
    } as unknown as CanvasRenderingContext2D;

    const prevPath2D = (globalThis as { Path2D?: unknown }).Path2D;
    (globalThis as { Path2D?: unknown }).Path2D = class { constructor(public readonly d?: string) {} };
    try {
      const snap = ctrl.snapshot();
      drawMainFallback(ctx, snap, store.state.video);
      drawHeaderBanner(ctx, snap, "CN360");
      expect(texts).toContain("DRIVE · OPERATOR CAMERA MONITOR");
      expect(texts).toContain("DRIVE COCKPIT");
      expect(texts).not.toContain("VEIL · ROBOT OPTICAL FEED");
    } finally {
      (globalThis as { Path2D?: unknown }).Path2D = prevPath2D;
    }
  });
});
