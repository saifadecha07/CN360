/**
 * Pure VEIL Embodiment state model.
 *
 * Separates visual perception state, physical robot embodiment state, and
 * per-sensor/actuator availability so the 3D chamber, desktop HUD, and mobile
 * companion present strictly truthful hardware vs simulation status.
 */
import type { AppState } from "../app/store";
import type { CockpitSnapshot } from "./safetyController";

export type PerceptionPhase = "initializing" | "perception_active" | "camera_unavailable";
export type EmbodimentPhase = "initializing" | "standby" | "embodied_active" | "fault";
export type SubsystemAvailability =
  | "active"
  | "available"
  | "initializing"
  | "simulated"
  | "unavailable"
  | "unverified";

export interface EmbodimentReadout {
  perceptionPhase: PerceptionPhase;
  embodimentPhase: EmbodimentPhase;
  hardwareKind: "hardware" | "simulated" | "unverified";
  headline: string;
  subline: string;
  canRetryCamera: boolean;
  canActivateAutoplay: boolean;
  diagnostics: Array<{ label: string; value: string; tone: "ok" | "warn" | "err" | "dim" }>;
  subsystems: {
    optics: { state: SubsystemAvailability; label: string };
    tiltServo: { state: SubsystemAvailability; label: string };
    driveChassis: { state: SubsystemAvailability; label: string };
    actLight: { state: SubsystemAvailability; label: string };
    battery: { state: SubsystemAvailability; label: string };
    jointsAndDepth: { state: "unavailable"; label: string };
  };
}

export function perceptionState(snap: CockpitSnapshot, video: AppState["video"]): string {
  if (!snap.connected) return "Control link lost";
  if (snap.robotSource === "mock") return "Camera unavailable in simulation";
  if (video.blocked) return "Camera playback needs activation";
  switch (video.state) {
    case "live": return "Live robot vision";
    case "connecting": return "Acquiring robot camera";
    case "reconnecting": return "Reacquiring robot camera";
    case "unauthorized": return "Camera sign-in required";
    case "unavailable": return "Camera unavailable";
    case "error": return "Camera signal error";
    case "offline": return "Camera offline";
    default: return "Waiting for camera";
  }
}

export function resolveEmbodimentReadout(
  snap: CockpitSnapshot,
  state: AppState,
  videoDecoded: boolean,
): EmbodimentReadout {
  const video = state.video;
  const health = state.health;
  const hw = health.hardware;
  const isMock = snap.robotSource === "mock";
  const hardwareKind: EmbodimentReadout["hardwareKind"] =
    snap.robotSource === "hardware" ? "hardware" : isMock ? "simulated" : "unverified";

  // 1. Perception Phase
  let perceptionPhase: PerceptionPhase;
  if (!snap.connected && state.link.state === "connecting") {
    perceptionPhase = "initializing";
  } else if (snap.connected && video.state === "live" && !video.blocked && videoDecoded) {
    perceptionPhase = "perception_active";
  } else if (
    snap.connected &&
    !isMock &&
    (video.state === "idle" || video.state === "connecting" || (video.state === "live" && !videoDecoded))
  ) {
    perceptionPhase = "initializing";
  } else {
    perceptionPhase = "camera_unavailable";
  }

  // 2. Embodiment Phase
  let embodimentPhase: EmbodimentPhase;
  const hasCriticalErr = health.problems.some((p) => p.level === "err");
  if (!snap.connected || snap.estopLatched || hasCriticalErr) {
    embodimentPhase = "fault";
  } else if (snap.headLinked || snap.driveArmed) {
    embodimentPhase = "embodied_active";
  } else if (hardwareKind === "unverified" || (hardwareKind === "hardware" && health.state === "unknown")) {
    embodimentPhase = "initializing";
  } else {
    embodimentPhase = "standby";
  }

  // 3. Per-subsystem truthful availability
  const opticsState: SubsystemAvailability =
    perceptionPhase === "perception_active" ? "active"
      : perceptionPhase === "initializing" ? "initializing"
      : isMock ? "unavailable" : "unavailable";
  const opticsLabel = perceptionState(snap, video);

  const tiltState: SubsystemAvailability =
    !snap.connected ? "unavailable"
      : isMock ? (snap.headLinked ? "active" : "simulated")
      : health.state !== "ok" ? "unverified"
      : hw?.pantilt ? (snap.headLinked ? "active" : "available")
      : "unavailable";
  const tiltLabel =
    tiltState === "active" ? `PAN ${snap.headPose.yaw >= 0 ? "+" : ""}${snap.headPose.yaw.toFixed(0)}° TILT ${snap.headPose.pitch >= 0 ? "+" : ""}${snap.headPose.pitch.toFixed(0)}° CMD`
      : tiltState === "available" ? "PAN/TILT READY"
      : tiltState === "simulated" ? "SIMULATED PAN/TILT"
      : tiltState === "unverified" ? "CHECKING /health"
      : "NO PAN/TILT SERVO";

  const driveState: SubsystemAvailability =
    !snap.connected || snap.estopLatched ? "unavailable"
      : isMock ? (snap.driveArmed ? "active" : "simulated")
      : health.state !== "ok" ? "unverified"
      : hw?.drive ? (snap.driveArmed ? "active" : "available")
      : "unavailable";
  const driveLabel =
    snap.estopLatched ? "E-STOP LATCHED"
      : driveState === "active" ? "ROVERC ARMED"
      : driveState === "available" ? "ROVERC READY"
      : driveState === "simulated" ? "SIMULATED CHASSIS"
      : driveState === "unverified" ? "CHECKING /health"
      : "ROVER ABSENT";

  const lightState: SubsystemAvailability =
    !snap.connected ? "unavailable"
      : snap.lightOn ? "active"
      : isMock ? "simulated"
      : health.state !== "ok" ? "unverified"
      : hw?.light ? "available" : "unavailable";
  const lightLabel =
    lightState === "active" ? "ACT LED ON"
      : lightState === "unavailable" ? "LED UNAVAILABLE"
      : "ACT LED OFF";

  const hasBattery = snap.telemetryFresh && snap.batteryV !== null && snap.batteryV > 0.1;
  const batteryState: SubsystemAvailability =
    hasBattery ? (isMock ? "simulated" : "available") : "unavailable";
  const batteryLabel = hasBattery
    ? `${snap.batteryV!.toFixed(2)} V${isMock ? " (SIM)" : ""}`
    : "UNMEASURED";

  // 4. Headline & Diagnostics
  const canActivateAutoplay = snap.connected && !isMock && video.blocked;
  const canRetryCamera = snap.connected && !isMock && !video.blocked &&
    (video.state === "offline" || video.state === "error" || video.state === "unavailable");

  let headline: string;
  let subline: string;
  if (perceptionPhase === "initializing") {
    headline = !snap.connected ? "INITIALIZING ROBOT LINK" : "INITIALIZING OPTICAL PERCEPTION";
    subline = !snap.connected
      ? "Handshaking CN360 Protocol v1 and verifying operator lease"
      : opticsLabel;
  } else if (perceptionPhase === "perception_active") {
    headline = snap.headLinked ? "EMBODIED · HEAD-FOLLOW ACTIVE" : "PERCEPTION ACTIVE";
    subline = isMock
      ? "Simulated telemetry · Live test stream"
      : `${snap.xrPresenting ? "VR Primary Control" : "Robot Optical Stream"} · ${opticsLabel}`;
  } else {
    headline = isMock ? "SIMULATION · CAMERA UNAVAILABLE" : "OPTICAL PERCEPTION UNAVAILABLE";
    subline = opticsLabel;
  }

  const diagnostics: EmbodimentReadout["diagnostics"] = [
    {
      label: "ROBOT LINK",
      value: snap.connected
        ? `${state.link.serverVersion || "Protocol v1"} (${hardwareKind.toUpperCase()})`
        : state.link.refusal === "busy" ? "OPERATOR BUSY (1013)" : (state.link.error ?? "DISCONNECTED"),
      tone: snap.connected ? (isMock ? "warn" : "ok") : "err",
    },
    {
      label: "OPTICS (WHEP)",
      value: isMock
        ? "Not simulated (connect Pi + MediaMTX for live video)"
        : video.error ? `${opticsLabel} — ${video.error}` : opticsLabel,
      tone: perceptionPhase === "perception_active" ? "ok"
        : perceptionPhase === "initializing" ? "warn" : (isMock ? "dim" : "err"),
    },
    {
      label: "PI /health",
      value: health.state === "ok"
        ? `cam=${health.camera}${health.tempC !== null ? ` · ${health.tempC.toFixed(1)}°C` : ""}`
        : health.state === "unsupported" ? "Not provided (mock / bridge)" : health.state.toUpperCase(),
      tone: health.problems.some((p) => p.level === "err") ? "err"
        : health.state === "ok" ? "ok" : "dim",
    },
    {
      label: "BODY / SENSORS",
      value: `${driveLabel} · ${tiltLabel} · Joints/Depth: None`,
      tone: embodimentPhase === "fault" ? "err"
        : embodimentPhase === "embodied_active" ? "ok" : "dim",
    },
  ];

  return {
    perceptionPhase,
    embodimentPhase,
    hardwareKind,
    headline,
    subline,
    canRetryCamera,
    canActivateAutoplay,
    diagnostics,
    subsystems: {
      optics: { state: opticsState, label: opticsLabel },
      tiltServo: { state: tiltState, label: tiltLabel },
      driveChassis: { state: driveState, label: driveLabel },
      actLight: { state: lightState, label: lightLabel },
      battery: { state: batteryState, label: batteryLabel },
      jointsAndDepth: { state: "unavailable", label: "NO ENCODERS / DEPTH" },
    },
  };
}
