/**
 * Shared Control & Safety Layer for both PICO 4 VR and PC Desktop Simulator.
 *
 * Guarantees identical control behavior across platforms and enforces all
 * robotics safety invariants:
 *   - Explicit E-STOP latch (immediately sends zero DRIVE + disables headLink)
 *   - Safe state on link loss, XR session end, or hidden tab
 *   - VEIL = the operator *is* the robot: in XR, head follow engages by itself
 *     and the real pan/tilt head turns with the headset (±80° each axis).
 *     The grip dead-man can drive the RoverC base while the head keeps following.
 *   - Honest runtime & hardware reporting (never fakes PICO 4 or Pan/Tilt)
 */
import type { Store } from "../app/store";
import type { Capabilities } from "../services/capabilities";
import type { CommandLoop } from "../services/commandLoop";
import { encodeHead, LIMITS, clamp, type SpeedMode } from "../services/protocol";
import type { RobotLink } from "../services/transport";
import {
  DEFAULT_HEAD_MAPPER_CONFIG,
  HeadTrackingMapper,
  panTiltCapabilityLabel,
  resolvePanTiltCapability,
  type HeadPose,
  type PanTiltCapability,
} from "./headMapper";

export type OperationMode = "DRIVE" | "VEIL";
export type RuntimeKind = "desktop-sim" | "vr-pico" | "vr-webxr";
export type XRSessionState = "idle" | "requesting" | "active" | "ended" | "error";
export type XRTrackingState = "inactive" | "tracking" | "limited" | "lost";

export interface CockpitSnapshot {
  mode: OperationMode;
  runtime: RuntimeKind;
  runtimeLabel: string;
  xrPresenting: boolean;
  xrSupported: boolean;
  xrUnavailableReason: string | null;
  xrSessionState: XRSessionState;
  xrTrackingState: XRTrackingState;
  xrVisibilityState: XRVisibilityState | "none";
  xrError: string | null;
  connected: boolean;
  robotSource: "mock" | "hardware" | "unverified";
  estopLatched: boolean;
  driveArmed: boolean;
  headLinked: boolean;
  /** Operator paused VEIL head follow (XR). */
  headFollowPaused: boolean;
  speedMode: SpeedMode;
  lightOn: boolean;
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
  readonly headMapper = new HeadTrackingMapper({
    ...DEFAULT_HEAD_MAPPER_CONFIG,
    neutralPitchDeg: 0,
    continuousYaw: false,
  });

  private _mode: OperationMode = "DRIVE";
  private _estopLatched = false;
  private _xrPresenting = false;
  private _xrSessionState: XRSessionState = "idle";
  private _xrTrackingState: XRTrackingState = "inactive";
  private _xrVisibilityState: XRVisibilityState | "none" = "none";
  private _xrError: string | null = null;
  private _displayZoom = 1.0;
  private manualPitch = 0;
  private manualYaw = 0;
  private _fps = 0;
  private _caps: Capabilities | null = null;
  private listeners = new Set<() => void>();
  private recenterHook: (() => void) | null = null;
  /** Operator paused VEIL head follow; it stays off until they resume. */
  private followPaused = false;
  /** A fresh heading reference is taken on the next pose (VEIL entry). */
  private needsReference = true;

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
  get manualCamera(): { yaw: number; pitch: number } { return { yaw: this.manualYaw, pitch: this.manualPitch }; }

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
      this._mode = "VEIL";
      this.followPaused = false;
      this.needsReference = true;
      this.store.patch("control", {
        headLink: false,
        driveArmed: false,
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

  /** Normal stop without latching E-STOP (cancels active motion & VEIL link). */
  normalStop(): void {
    this._mode = "DRIVE";
    this.headMapper.resetOutput();
    this.commands.disarm(true);
    this.notify();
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
      this.commands.disarm(false);
      this.notify();
    }
  }

  /**
   * Shared drive input for both VR controllers and PC Desktop Simulator.
   * Respects connection state, hidden tab, and E-STOP latch.
   */
  setDriveInput(linear: number, angular: number, armed: boolean, strafe = 0): void {
    if (!this.connected || this._estopLatched || document.hidden || this.store.state.health.hardware?.drive === false) {
      this.releaseDrive();
      return;
    }
    const lin = clamp(linear, -1, 1);
    const ang = clamp(angular, -1, 1);
    const slide = clamp(strafe, -1, 1);
    const shouldArm = armed && (Math.abs(lin) > 0.005 || Math.abs(ang) > 0.005 || Math.abs(slide) > 0.005);
    if (!shouldArm) {
      this.releaseDrive();
      return;
    }
    // VEIL keeps the head following while the base drives: you are the robot.
    this.store.patch("control", {
      driveArmed: true,
      drive: { linear: lin, angular: ang, strafe: slide },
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
    if (this.store.state.health.hardware?.light === false) return;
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

  /** Drive-mode tilt uses the Pi servo's physical limits. */
  nudgeCamera(deltaPitch: number): void {
    if (this._mode !== "DRIVE" || this._estopLatched || this.store.state.health.hardware?.pantilt === false) return;
    this.setCameraPitch(clamp(this.manualPitch + deltaPitch, LIMITS.pitch.min, LIMITS.pitch.max));
  }

  private setCameraPitch(pitch: number): void {
    this.setCameraPanTilt(this.manualYaw, pitch);
  }

  /** Manual pan/tilt target for DRIVE gamepad control. The protocol clamps to
   * the physical 160° (±80°) pan and tilt envelope. */
  setCameraPanTilt(yaw: number, pitch: number): void {
    if (this._mode !== "DRIVE" || this._estopLatched || this.store.state.health.hardware?.pantilt === false) return;
    this.manualYaw = clamp(yaw, LIMITS.yaw.min, LIMITS.yaw.max);
    this.manualPitch = clamp(pitch, LIMITS.pitch.min, LIMITS.pitch.max);
    this.store.patch("control", { head: { yaw: this.manualYaw, pitch: this.manualPitch, roll: 0 } });
    if (this.connected) {
      this.link.send(encodeHead(this.link.seq.next(), { yaw: this.manualYaw, pitch: this.manualPitch, roll: 0 }));
      this.store.patch("telemetry", { sentSeq: this.link.seq.current });
    }
    this.notify();
  }

  /** VEIL desktop target: move the physical pan/tilt head directly. */
  setVeilCameraTarget(yaw: number, pitch: number): void {
    if (this._mode !== "VEIL" || this._estopLatched || !this.connected || this.store.state.health.hardware?.pantilt === false) return;
    const target = {
      yaw: clamp(yaw, LIMITS.yaw.min, LIMITS.yaw.max),
      pitch: clamp(pitch, LIMITS.pitch.min, LIMITS.pitch.max),
      roll: 0,
    };
    this.store.patch("control", { head: target, headLink: false });
    this.link.send(encodeHead(this.link.seq.next(), target));
    this.store.patch("telemetry", { sentSeq: this.link.seq.current });
    this.notify();
  }

  nudgeVeilCamera(deltaYaw: number, deltaPitch: number): void {
    if (this._mode !== "VEIL") return;
    const current = this.store.state.control.head;
    this.setVeilCameraTarget(current.yaw + deltaYaw, current.pitch + deltaPitch);
  }

  resetCamera(): void {
    if (this._estopLatched) return;
    if (this._mode === "VEIL") {
      this.recenterView();
      return;
    }
    this.setCameraPanTilt(0, 0);
  }

  /** Can the real pan/tilt head follow the headset right now? */
  private get canFollow(): boolean {
    const state = this.store.state;
    return this._mode === "VEIL" && this.connected && !this._estopLatched &&
      this._xrPresenting && this.hasUsableTracking && !document.hidden &&
      (state.link.source === "mock" ||
        (state.health.state === "ok" && state.health.hardware?.pantilt === true));
  }

  get headFollowPaused(): boolean { return this.followPaused; }

  /** Resume (or start) VEIL head follow. In XR it also engages by itself. */
  beginHeadFollow(): void {
    this.followPaused = false;
    if (!this.canFollow) { this.notify(); return; }
    this.engageFollow(this.headMapper.raw);
  }

  /** Operator pause: the head holds still until follow is resumed. */
  endHeadFollow(): void {
    this.followPaused = true;
    this.dropHeadLink();
  }

  toggleHeadFollow(): void {
    if (this.store.state.control.headLink || !this.followPaused) this.endHeadFollow();
    else this.beginHeadFollow();
  }

  private engageFollow(raw: HeadPose): void {
    if (this.needsReference) {
      this.headMapper.recenter(raw, false, 0);
      this.needsReference = false;
    }
    this.commands.refreshHeadLease();
    this.store.patch("control", { head: this.headMapper.current, headLink: true });
    this.notify();
  }

  /** Stop sending HEAD (and stop the base) without changing operator intent. */
  private dropHeadLink(): void {
    if (!this.store.state.control.headLink) return;
    this.commands.disarm(true);
    this.notify();
  }

  private get hasUsableTracking(): boolean {
    return this._xrTrackingState === "tracking" && this._xrVisibilityState === "visible";
  }

  /** Make where the operator is looking now the robot's straight-ahead. */
  recenterView(): void {
    this.headMapper.recenter(this.headMapper.raw, false, 0);
    this.needsReference = false;
    if (this.store.state.control.headLink) this.store.patch("control", { head: this.headMapper.current });
    else if (this._mode === "VEIL") this.setVeilCameraTarget(0, 0);
    this.recenterHook?.();
    this.notify();
  }

  /** Called every render frame with raw headset/simulated pose. */
  onHeadPose(raw: HeadPose, dtSec: number): void {
    if (this.store.state.control.headLink && !this.canFollow) this.dropHeadLink();
    if (this.needsReference && this._mode === "VEIL" && this._xrPresenting && this.hasUsableTracking) {
      this.headMapper.recenter(raw, false, 0);
      this.needsReference = false;
    }
    const mapped = this.headMapper.update(raw, dtSec);
    if (!this.store.state.control.headLink && !this.followPaused && this.canFollow) this.engageFollow(raw);
    if (this.store.state.control.headLink) {
      this.commands.refreshHeadLease();
      this.store.patch("control", { head: mapped });
    }
  }

  /** Update WebXR session lifecycle status and error message. */
  onXRSessionState(state: XRSessionState, error: string | null = null): void {
    this._xrSessionState = state;
    this._xrError = error;
    this.notify();
  }

  /** Update WebXR head-tracking and session visibility state without triggering heavy store re-renders every frame. */
  onXRTrackingState(state: XRTrackingState, visibility?: XRVisibilityState | "none"): void {
    const changed = this._xrTrackingState !== state || (visibility !== undefined && this._xrVisibilityState !== visibility);
    this._xrTrackingState = state;
    if (visibility !== undefined) this._xrVisibilityState = visibility;
    if (!this.hasUsableTracking) this.dropHeadLink();
    if (changed) this.notify();
  }

  /** Called when WebXR session starts or ends. Ending XR enters safe state immediately. */
  onXRChange(presenting: boolean): void {
    this._xrPresenting = presenting;
    if (presenting) {
      this._xrSessionState = "active";
      this._xrError = null;
    } else {
      this._mode = "DRIVE";
      this._xrTrackingState = "inactive";
      this._xrVisibilityState = "none";
      if (this._xrSessionState !== "error") this._xrSessionState = "ended";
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

  /** Pause output during a missing XR pose. Follow resumes by itself on recovery. */
  onTrackingGap(): void {
    this.commands.disarm();
    this.notify();
  }

  /**
   * Tracking came back. The reference space is unchanged, so keep the heading
   * reference (no jump). Pass `resetReference` when the runtime re-zeroed the
   * reference space (PICO recenter), so the new forward becomes straight-ahead.
   */
  onTrackingRecovered(raw: HeadPose, resetReference = false): void {
    if (resetReference) {
      this.headMapper.recenter(raw, false, 0);
      this.needsReference = false;
    }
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
      xrSessionState: this._xrSessionState,
      xrTrackingState: this._xrTrackingState,
      xrVisibilityState: this._xrVisibilityState,
      xrError: this._xrError,
      connected: this.connected,
      robotSource: s.link.source,
      estopLatched: this._estopLatched,
      driveArmed: s.control.driveArmed,
      headLinked: s.control.headLink,
      headFollowPaused: this.followPaused,
      speedMode: s.control.speedMode,
      lightOn: s.control.lightOn,
      displayZoom: this._displayZoom,
      headPose: this._mode === "VEIL" ? this.headMapper.current : { ...this.manualCamera, roll: 0 },
      manualCamera: this.manualCamera,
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
