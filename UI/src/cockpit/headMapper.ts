/**
 * HeadTrackingMapper: separates VR headset world pose from robot camera commands.
 *
 * Computes relative head rotation from an operator reference pose (set on
 * recenter or VEIL mode entry), applies deadzone + smoothing + hardware limits,
 * and reports honest hardware pan/tilt capability.
 */
import type { AppState } from "../app/store";
import { LIMITS, clamp, normalizeAngle } from "../services/protocol";

export interface HeadPose {
  yaw: number;
  pitch: number;
  roll: number;
}

export type PanTiltCapability =
  | "hardware-tilt-base-yaw"
  | "base-yaw-only"
  | "simulation"
  | "unverified";

export interface HeadMapperConfig {
  yawDeadzoneDeg: number;
  pitchDeadzoneDeg: number;
  smoothingHz: number;
  yawLimits: { min: number; max: number };
  pitchLimits: { min: number; max: number };
  neutralPitchDeg?: number;
  continuousYaw?: boolean;
}

export const DEFAULT_HEAD_MAPPER_CONFIG: HeadMapperConfig = {
  yawDeadzoneDeg: 2.0,
  pitchDeadzoneDeg: 1.5,
  smoothingHz: 10,
  yawLimits: LIMITS.yaw,
  // Pi SG90 tilt servo supports -30 up .. +45 down (protocol limits -45..45)
  pitchLimits: { min: -30, max: LIMITS.pitch.max },
};

function applyDeadzone(angle: number, dz: number): number {
  const a = Math.abs(angle);
  if (a <= dz) return 0;
  return Math.sign(angle) * (a - dz);
}

export class HeadTrackingMapper {
  private referenceYaw = 0;
  private referencePitch = 0;
  private neutralPitch = 0;
  private unwrappedYaw = 0;
  private smoothed: HeadPose = { yaw: 0, pitch: 0, roll: 0 };
  private rawLatest: HeadPose = { yaw: 0, pitch: 0, roll: 0 };

  constructor(private readonly cfg: HeadMapperConfig = DEFAULT_HEAD_MAPPER_CONFIG) {
    this.resetOutput();
  }

  /** Set the current raw headset pose as the neutral "forward" reference. */
  recenter(raw: HeadPose = this.rawLatest, includePitch = false, pitch = this.cfg.neutralPitchDeg ?? 0): void {
    this.referenceYaw = normalizeAngle(raw.yaw);
    this.referencePitch = includePitch ? raw.pitch : 0;
    this.unwrappedYaw = 0;
    this.rawLatest = { ...raw };
    this.resetOutput();
    this.neutralPitch = clamp(pitch, this.cfg.pitchLimits.min, this.cfg.pitchLimits.max);
    this.smoothed.pitch = this.neutralPitch;
  }

  /** Reset smoothed output immediately to zero (e.g. on E-STOP or mode exit). */
  resetOutput(): void {
    this.neutralPitch = this.cfg.neutralPitchDeg ?? 0;
    this.smoothed = { yaw: 0, pitch: this.neutralPitch, roll: 0 };
  }

  /**
   * Update with the latest headset pose (yaw + = right, pitch + = down)
   * and return the smoothed, clamped relative robot head target.
   */
  update(raw: HeadPose, dtSec: number): HeadPose {
    this.unwrappedYaw += normalizeAngle(raw.yaw - this.rawLatest.yaw);
    this.rawLatest = { ...raw };
    const relYaw = this.cfg.continuousYaw ? this.unwrappedYaw : normalizeAngle(raw.yaw - this.referenceYaw);
    const relPitch = clamp(raw.pitch - this.referencePitch, -80, 80);

    const yaw = applyDeadzone(relYaw, this.cfg.yawDeadzoneDeg);
    const targetYaw = this.cfg.continuousYaw
      ? (Math.abs(relYaw) <= this.cfg.yawDeadzoneDeg ? 0 : relYaw)
      : clamp(yaw, this.cfg.yawLimits.min, this.cfg.yawLimits.max);
    const targetPitch = clamp(
      this.neutralPitch + applyDeadzone(relPitch, this.cfg.pitchDeadzoneDeg),
      this.cfg.pitchLimits.min,
      this.cfg.pitchLimits.max,
    );
    const targetRoll = clamp(normalizeAngle(raw.roll), LIMITS.roll.min, LIMITS.roll.max);

    const alpha = 1 - Math.exp(-this.cfg.smoothingHz * Math.max(0.001, Math.min(dtSec, 0.1)));
    this.smoothed = {
      yaw: this.smoothed.yaw + (targetYaw - this.smoothed.yaw) * alpha,
      pitch: this.smoothed.pitch + (targetPitch - this.smoothed.pitch) * alpha,
      roll: this.smoothed.roll + (targetRoll - this.smoothed.roll) * alpha,
    };
    return this.current;
  }

  get current(): HeadPose {
    return { ...this.smoothed };
  }

  get raw(): HeadPose {
    return { ...this.rawLatest };
  }

  get refYaw(): number {
    return this.referenceYaw;
  }
}

/** Honest hardware pan/tilt capability check — never fakes support. */
export function resolvePanTiltCapability(state: AppState): PanTiltCapability {
  if (state.link.source === "mock") return "simulation";
  if (state.link.source !== "hardware") return "unverified";
  if (state.health.state === "ok" && state.health.hardware) {
    return state.health.hardware.pantilt ? "hardware-tilt-base-yaw" : "base-yaw-only";
  }
  return "unverified";
}

export function panTiltCapabilityLabel(cap: PanTiltCapability): string {
  switch (cap) {
    case "hardware-tilt-base-yaw": return "HARDWARE (TILT SERVO + BASE YAW)";
    case "base-yaw-only": return "UNSUPPORTED TILT · BASE YAW ONLY";
    case "simulation": return "SIMULATION";
    case "unverified": return "UNVERIFIED";
  }
}
