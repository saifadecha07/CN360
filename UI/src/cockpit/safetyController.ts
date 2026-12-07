/**
 * Shared Control & Safety Layer for both PICO 4 VR and PC Desktop Simulator.
 *
 * Guarantees identical control behavior across platforms and enforces all
 * robotics safety invariants:
 *   - Explicit E-STOP latch (immediately sends zero DRIVE + disables headLink)
 *   - Safe state on link loss, XR session end, or hidden tab
 *   - Mutual exclusion between DRIVE manual camera nudges and VEIL head tracking
 *   - Honest runtime & hardware reporting (never fakes PICO 4 or Pan/Tilt)
 */
import type { Store } from "../app/store";
import type { Capabilities } from "../services/capabilities";
import type { CommandLoop } from "../services/commandLoop";
import { encodeHead, LIMITS, clamp, type SpeedMode } from "../services/protocol";
import type { RobotLink } from "../services/transport";
import {
  HeadTrackingMapper,
  panTiltCapabilityLabel,
  resolvePanTiltCapability,
  type HeadPose,
  type PanTiltCapability,
} from "./headMapper";

export type OperationMode = "DRIVE" | "VEIL";
export type RuntimeKind = "desktop-sim" | "vr-pico" | "vr-webxr";

export interface CockpitSnapshot {
  mode: OperationMode;
  runtime: RuntimeKind;
  runtimeLabel: string;
  xrPresenting: boolean;
  xrSupported: boolean;
  xrUnavailableReason: string | null;
  connected: boolean;
  robotSource: "mock" | "hardware" | "unverified";
  estopLatched: boolean;
  driveArmed: boolean;
  speedMode: SpeedMode;
  lightOn: boolean;
  lightLevel: number;
  displayZoom: number;
  headPose: HeadPose;
  manualCamera: { yaw: number; pitch: number };
  panTiltCapability: PanTiltCapability;
  panTiltLabel: string;
  batteryV: number | null;
  lastStatusAt: number | null;
  ackSeq: number | null;
  sentSeq: number;
  fps: number;
  telemetryFresh: boolean;
}

export class CockpitController {
  readonly headMapper = new HeadTrackingMapper();

  private _mode: OperationMode = "DRIVE";
  private _estopLatched = false;
  private _xrPresenting = false;
  private _displayZoom = 1.0;
  private _manualCamera = { yaw: 0, pitch: 0 };
  private _fps = 0;
  private _caps: Capabilities | null = null;
  private listeners = new Set<() => void>();
  private recenterHook: (() => void) | null = null;

  constructor(
    readonly store: Store,
    readonly link: RobotLink,
    readonly commands: CommandLoop,
  ) {}

  setCapabilities(caps: Capabilities): void {
    this._caps = caps;
    this.notify();
  }

  setRecenterHook(fn: () => void): void {
    this.recenterHook = fn;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    this.listeners.forEach((fn) => fn());
  }

  get mode(): OperationMode { return this._mode; }
  get estopLatched(): boolean { return this._estopLatched; }
  get xrPresenting(): boolean { return this._xrPresenting; }
  get displayZoom(): number { return this._displayZoom; }
  get manualCamera(): { yaw: number; pitch: number } { return { ...this._manualCamera }; }

  get connected(): boolean {
    const l = this.store.state.link;
    return l.state === "connected" && l.source !== "unverified";
  }

  get runtime(): RuntimeKind {
    if (!this._xrPresenting) return "desktop-sim";
    return this._caps?.likelyPico ? "vr-pico" : "vr-webxr";
  }

  get runtimeLabel(): string {
    switch (this.runtime) {
      case "vr-pico": return "PICO 4 VR · ACTIVE";
      case "vr-webxr": return "WEBXR VR · ACTIVE";
      case "desktop-sim": return "DESKTOP SIMULATION";
    }
  }

  setFps(fps: number): void {
    this._fps = Math.round(fps);
  }

  /** Switch between DRIVE and VEIL modes safely, clearing all held inputs. */
  setMode(next: OperationMode): void {
    if (this._mode === next) return;
    this.commands.disarm(true);
    this.headMapper.resetOutput();

    if (next === "VEIL") {
      if (this._estopLatched || !this.connected) {
        this._mode = "DRIVE";
        this.notify();
        return;
      }
      this.headMapper.recenter(this.headMapper.raw, false);
      this._mode = "VEIL";
      this.store.patch("control", {
        headLink: true,
        driveArmed: false,
        head: { yaw: 0, pitch: 0, roll: 0 },
        drive: { linear: 0, angular: 0, strafe: 0 },
      });
    } else {
      this._mode = "DRIVE";
      this.store.patch("control", {
        headLink: false,
        driveArmed: false,
        drive: { linear: 0, angular: 0, strafe: 0 },
      });
    }
    this.notify();
  }

  toggleMode(): void {
    this.setMode(this._mode === "DRIVE" ? "VEIL" : "DRIVE");
  }

  /** Immediate safety stop: zeroes motors, drops VEIL head link, latches E-STOP. */
  emergencyStop(): void {
    this._estopLatched = true;
    this._mode = "DRIVE";
    this.headMapper.resetOutput();
    this.commands.disarm(true);
    this.notify();
  }

  /** Clear E-STOP latch after operator confirmation so driving can resume. */
  resetEmergencyStop(): void {
    if (!this._estopLatched) return;
    this._estopLatched = false;
    this.notify();
  }

  /** Release active drive input without latching E-STOP (e.g., key up or grip release). */
  releaseDrive(): void {
    if (this.store.state.control.driveArmed || this.store.state.control.drive.linear !== 0 || this.store.state.control.drive.angular !== 0) {
      this.commands.disarm(this._mode !== "VEIL");
      this.notify();
    }
  }

  /**
   * Shared drive input for both VR controllers and PC Desktop Simulator.
   * Respects connection state, hidden tab, and E-STOP latch.
   */
  setDriveInput(linear: number, angular: number, armed: boolean): void {
    if (!this.connected || this._estopLatched || document.hidden) {
      this.releaseDrive();
      return;
    }
    const lin = clamp(linear, -1, 1);
    const ang = clamp(angular, -1, 1);
    const shouldArm = armed && (Math.abs(lin) > 0.005 || Math.abs(ang) > 0.005);
    if (!shouldArm) {
      this.releaseDrive();
      return;
    }
    this.store.patch("control", {
      driveArmed: true,
      drive: { linear: lin, angular: ang, strafe: 0 },
    });
    this.notify();
  }

  setSpeedMode(speedMode: SpeedMode): void {
    if (this.store.state.control.speedMode === speedMode) return;
    this.store.patch("control", { speedMode });
    this.notify();
  }

  toggleSpeedMode(): void {
    this.setSpeedMode(this.store.state.control.speedMode === 1 ? 2 : 1);
  }

  toggleLight(): void {
    const c = this.store.state.control;
    this.store.patch("control", { lightOn: !c.lightOn });
    this.notify();
  }

  adjustDisplayZoom(delta: number): void {
    this._displayZoom = clamp(Number((this._displayZoom + delta).toFixed(2)), 1.0, 2.5);
    this.notify();
  }

  resetDisplayZoom(): void {
    this._displayZoom = 1.0;
    this.notify();
  }

  /**
   * Manual camera tilt/pan in DRIVE mode (never active in VEIL mode where head pose rules).
   * Sends a single HEAD command over WebSocket when connected.
   */
  nudgeCamera(deltaYaw: number, deltaPitch: number): void {
    if (this._mode !== "DRIVE" || this._estopLatched) return;
    const yaw = clamp(this._manualCamera.yaw + deltaYaw, LIMITS.yaw.min, LIMITS.yaw.max);
    const pitch = clamp(this._manualCamera.pitch + deltaPitch, -30, LIMITS.pitch.max);
    this._manualCamera = { yaw, pitch };
    this.store.patch("control", { head: { yaw, pitch, roll: 0 } });
    if (this.connected) {
      this.link.send(encodeHead(this.link.seq.next(), { yaw: 0, pitch, roll: 0 }));
      this.store.patch("telemetry", { sentSeq: this.link.seq.current });
    }
    this.notify();
  }

  resetCamera(): void {
    if (this._estopLatched) return;
    this._manualCamera = { yaw: 0, pitch: 0 };
    if (this._mode === "VEIL") {
      this.recenterView();
      return;
    }
    this.store.patch("control", { head: { yaw: 0, pitch: 0, roll: 0 } });
    if (this.connected) {
      this.link.send(encodeHead(this.link.seq.next(), { yaw: 0, pitch: 0, roll: 0 }));
      this.store.patch("telemetry", { sentSeq: this.link.seq.current });
    }
    this.notify();
  }

  /** Recenter the VR cockpit view and head tracking reference pose. */
  recenterView(): void {
    this.headMapper.recenter(this.headMapper.raw, false);
    this.recenterHook?.();
    if (this._mode === "VEIL") {
      this.store.patch("control", { head: { yaw: 0, pitch: 0, roll: 0 } });
    }
    this.notify();
  }

  /** Called every render frame with raw headset/simulated pose. */
  onHeadPose(raw: HeadPose, dtSec: number): void {
    if (this._mode !== "VEIL") {
      // In DRIVE mode, track raw pose only so VEIL entry/recenter knows current heading,
      // but NEVER modify robot head/drive commands.
      this.headMapper.update(raw, dtSec);
      return;
    }
    if (!this.connected || this._estopLatched) {
      if (this.store.state.control.headLink) {
        this.setMode("DRIVE");
      }
      return;
    }
    const mapped = this.headMapper.update(raw, dtSec);
    this.store.patch("control", {
      headLink: true,
      head: { yaw: mapped.yaw, pitch: mapped.pitch, roll: mapped.roll },
    });
  }

  /** Called when WebXR session starts or ends. Ending XR enters safe state immediately. */
  onXRChange(presenting: boolean): void {
    this._xrPresenting = presenting;
    if (!presenting) {
      this._mode = "DRIVE";
      this.headMapper.resetOutput();
      this.commands.disarm(true);
    }
    this.notify();
  }

  /** Called when robot link drops or page goes hidden. */
  onSafeStateTrigger(): void {
    if (this._mode === "VEIL") this._mode = "DRIVE";
    this.headMapper.resetOutput();
    this.commands.disarm(true);
    this.notify();
  }

  snapshot(now = Date.now()): CockpitSnapshot {
    const s = this.store.state;
    const cap = resolvePanTiltCapability(s);
    const fresh = s.telemetry.lastStatusAt !== null && now - s.telemetry.lastStatusAt < 3000;
    return {
      mode: this._mode,
      runtime: this.runtime,
      runtimeLabel: this.runtimeLabel,
      xrPresenting: this._xrPresenting,
      xrSupported: !!this._caps?.immersiveVr,
      xrUnavailableReason: this._caps
        ? (!this._caps.webxr ? "Browser lacks WebXR (open in PICO Browser)"
          : !this._caps.secureContext ? "WebXR requires HTTPS (port 8443)"
          : !this._caps.immersiveVr ? "No VR headset detected" : null)
        : "Checking WebXR…",
      connected: this.connected,
      robotSource: s.link.source,
      estopLatched: this._estopLatched,
      driveArmed: s.control.driveArmed,
      speedMode: s.control.speedMode,
      lightOn: s.control.lightOn,
      lightLevel: s.control.lightLevel,
      displayZoom: this._displayZoom,
      headPose: this._mode === "VEIL" ? this.headMapper.current : { ...this._manualCamera, roll: 0 },
      manualCamera: { ...this._manualCamera },
      panTiltCapability: cap,
      panTiltLabel: panTiltCapabilityLabel(cap),
      batteryV: s.telemetry.batteryV,
      lastStatusAt: s.telemetry.lastStatusAt,
      ackSeq: s.telemetry.ackSeq,
      sentSeq: s.telemetry.sentSeq,
      fps: this._fps,
      telemetryFresh: fresh,
    };
  }
}
