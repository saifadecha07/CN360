/**
 * High-contrast, VEIL-styled Canvas2D renderers for the 3D cockpit displays.
 * Designed for legibility at VR angular resolution (1.5 m – 3.6 m viewing distance).
 */
import type { AppState } from "../app/store";
import type { CockpitSnapshot } from "./safetyController";
import type { TourStop } from "./tourGuide";
import type { HandInputSnapshot, XRControllerDiag } from "./xrInteraction";
import {
  VEIL_FONT,
  VEIL_MONO,
  VEIL_PALETTE as P,
  drawCornerBrackets,
  drawVeilPanelFrame,
  drawVeilSeal,
  roundRect,
} from "./palette";

function pill(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  text: string,
  tone: "ok" | "warn" | "err" | "gold" | "dim",
): void {
  const colors = {
    ok: { bg: "rgba(126, 211, 155, 0.14)", border: P.statusOk, fg: P.statusOk },
    warn: { bg: "rgba(229, 185, 103, 0.14)", border: P.statusWarn, fg: P.statusWarn },
    err: { bg: "rgba(129, 46, 39, 0.45)", border: P.statusErr, fg: "#FFB4AC" },
    gold: { bg: "rgba(213, 168, 94, 0.16)", border: P.champagneGold, fg: P.warmIvory },
    dim: { bg: "rgba(255, 255, 255, 0.04)", border: P.champagneGoldDim, fg: P.mutedIvory },
  }[tone];
  roundRect(g, x, y, w, h, h / 2);
  g.fillStyle = colors.bg;
  g.fill();
  g.strokeStyle = colors.border;
  g.lineWidth = 2;
  g.stroke();
  g.fillStyle = colors.fg;
  g.font = `600 20px ${VEIL_FONT}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, x + w / 2, y + h / 2 + 1);
}

/** Main Panoramic Screen fallback when video track is not active. */
export function drawMainFallback(
  g: CanvasRenderingContext2D,
  snap: CockpitSnapshot,
  videoState: AppState["video"],
): void {
  const W = 1280, H = 640;
  const grad = g.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.6);
  grad.addColorStop(0, "#24110E");
  grad.addColorStop(1, "#0B0605");
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);

  // Subtle architectural grid
  g.strokeStyle = "rgba(213, 168, 94, 0.07)";
  g.lineWidth = 1;
  for (let x = 64; x < W; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let y = 64; y < H; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }

  drawCornerBrackets(g, 34, 34, W - 68, H - 68, 36, "rgba(213, 168, 94, 0.48)");
  drawVeilSeal(g, W / 2, 200, 44);

  const sourceTag =
    snap.robotSource === "mock" ? "SIMULATED ROBOT · NO VIDEO STREAM"
      : videoState.state === "connecting" || videoState.state === "reconnecting" ? "CONNECTING CAMERA STREAM…"
      : videoState.state === "unauthorized" ? "CAMERA AUTH REQUIRED"
      : videoState.state === "offline" ? "CAMERA OFFLINE · NO SIGNAL"
      : "NO VIDEO SIGNAL";

  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = P.warmIvory;
  g.font = `600 44px ${VEIL_FONT}`;
  g.fillText("VEIL · ROBOT OPTICAL FEED", W / 2, 310);

  g.fillStyle = P.champagneGold;
  g.font = `600 24px ${VEIL_MONO}`;
  g.fillText(sourceTag, W / 2, 368);

  const detail =
    snap.robotSource === "mock"
      ? "Mock WebSocket telemetry active · Connect Raspberry Pi + MediaMTX for live video"
      : (videoState.error ?? "Waiting for WebRTC WHEP stream from /cam/whep").slice(0, 82);
  g.fillStyle = P.mutedIvory;
  g.font = `400 20px ${VEIL_FONT}`;
  g.fillText(detail, W / 2, 424);

  if (snap.estopLatched) {
    pill(g, W / 2 - 190, 478, 380, 52, "EMERGENCY STOP LATCHED", "err");
  } else {
    pill(
      g,
      W / 2 - 180,
      478,
      360,
      48,
      `MODE: ${snap.mode} · ${snap.runtimeLabel}`,
      snap.mode === "VEIL" ? "gold" : "dim",
    );
  }
}

/** Overhead Architectural Header Canvas (1536 x 256). */
export function drawHeaderBanner(
  g: CanvasRenderingContext2D,
  snap: CockpitSnapshot,
  robotName: string,
): void {
  const W = 1536, H = 256;
  g.clearRect(0, 0, W, H);
  drawVeilPanelFrame(g, W, H, { radius: 22, bgTop: "#1F1210", bgBot: "#0E0807" });

  // Left: Brand + Seal
  drawVeilSeal(g, 76, 86, 28);
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillStyle = P.warmIvory;
  g.font = `600 32px ${VEIL_FONT}`;
  g.fillText("VEIL", 122, 74);
  g.fillStyle = P.champagneGold;
  g.font = `500 18px ${VEIL_FONT}`;
  g.fillText("CONTROL ROOM", 122, 108);

  // Center: Title + Mode Indicator
  g.textAlign = "center";
  g.fillStyle = P.warmIvory;
  g.font = `600 40px ${VEIL_FONT}`;
  g.fillText("ห้องขับ 360°", W / 2, 62);
  g.fillStyle = P.mutedIvory;
  g.font = `500 20px ${VEIL_FONT}`;
  g.fillText(`${robotName} · Robot Controller`, W / 2, 104);

  // Mode Tabs visual summary at bottom center
  const driveActive = snap.mode === "DRIVE";
  const tabW = 240, tabH = 66, gap = 18;
  const startX = W / 2 - tabW - gap / 2;
  const tabY = 154;

  // DRIVE tab
  roundRect(g, startX, tabY, tabW, tabH, 16);
  g.fillStyle = driveActive ? "rgba(213, 168, 94, 0.24)" : "rgba(255,255,255,0.03)";
  g.fill();
  g.strokeStyle = driveActive ? P.champagneGoldBright : P.champagneGoldDim;
  g.lineWidth = driveActive ? 3 : 1.5;
  g.stroke();
  g.fillStyle = driveActive ? P.warmIvory : P.mutedIvory;
  g.font = `700 24px ${VEIL_FONT}`;
  g.fillText("DRIVE", startX + tabW / 2, tabY + 24);
  g.font = `400 16px ${VEIL_FONT}`;
  g.fillText("ควบคุมผ่านห้องขับ", startX + tabW / 2, tabY + 48);

  // VEIL tab
  const veilX = W / 2 + gap / 2;
  roundRect(g, veilX, tabY, tabW, tabH, 16);
  g.fillStyle = !driveActive ? "rgba(213, 168, 94, 0.24)" : "rgba(255,255,255,0.03)";
  g.fill();
  g.strokeStyle = !driveActive ? P.champagneGoldBright : P.champagneGoldDim;
  g.lineWidth = !driveActive ? 3 : 1.5;
  g.stroke();
  g.fillStyle = !driveActive ? P.warmIvory : P.mutedIvory;
  g.font = `700 24px ${VEIL_FONT}`;
  g.fillText("VEIL", veilX + tabW / 2, tabY + 24);
  g.font = `400 16px ${VEIL_FONT}`;
  g.fillText("ผสานมุมมองหุ่นยนต์", veilX + tabW / 2, tabY + 48);

  // Right: Connection + Honest Runtime + Battery
  const connText = !snap.connected ? "DISCONNECTED"
    : snap.robotSource === "mock" ? "CONNECTED · SIMULATED"
    : "CONNECTED · HARDWARE";
  const connTone = !snap.connected ? "err" : snap.robotSource === "mock" ? "warn" : "ok";
  pill(g, W - 404, 34, 366, 46, connText, connTone);

  const rtTone = snap.runtime === "desktop-sim" ? "warn" : "ok";
  pill(g, W - 404, 92, 366, 42, snap.runtimeLabel, rtTone);

  const battStr = snap.batteryV !== null && snap.batteryV > 0.1
    ? `${snap.batteryV.toFixed(2)} V`
    : "BATT N/A";
  const fpsStr = snap.fps > 0 ? `${snap.fps} FPS` : "-- FPS";
  g.textAlign = "right";
  g.fillStyle = P.warmIvory;
  g.font = `600 22px ${VEIL_MONO}`;
  g.fillText(`${battStr}  ·  ${fpsStr}`, W - 42, 188);
}

/** Left Robot Status Display (896 x 640). */
export function drawLeftStatusDisplay(
  g: CanvasRenderingContext2D,
  snap: CockpitSnapshot,
  state: AppState,
  robotName: string,
): void {
  const W = 896, H = 640;
  g.clearRect(0, 0, W, H);
  drawVeilPanelFrame(g, W, H);

  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillStyle = P.champagneGold;
  g.font = `600 22px ${VEIL_FONT}`;
  g.fillText("ROBOT STATUS", 48, 56);

  g.fillStyle = P.warmIvory;
  g.font = `700 38px ${VEIL_FONT}`;
  g.fillText(robotName, 48, 104);

  const statusTone = !snap.connected ? "err" : snap.robotSource === "mock" ? "warn" : "ok";
  const statusText = !snap.connected ? "OFFLINE"
    : snap.robotSource === "mock" ? "SIMULATED"
    : "ONLINE · HARDWARE";
  pill(g, 48, 138, 250, 42, statusText, statusTone);

  // Metrics rows
  const rows: Array<[string, string, string]> = [
    [
      "LINK",
      snap.connected ? `${state.link.serverVersion || "Protocol v1"}` : (state.link.error ?? "Disconnected"),
      snap.connected ? P.statusOk : P.statusErr,
    ],
    [
      "BATTERY",
      snap.batteryV !== null && snap.batteryV > 0.1
        ? `${snap.batteryV.toFixed(2)} V${snap.robotSource === "mock" ? " (mock)" : ""}`
        : "Not measured (0.00 V)",
      snap.batteryV !== null && snap.batteryV > 0.1 ? P.warmIvory : P.mutedIvory,
    ],
    [
      "VIDEO STREAM",
      state.video.state.toUpperCase(),
      state.video.state === "live" ? P.statusOk : P.mutedIvory,
    ],
    [
      "PAN / TILT",
      snap.panTiltLabel,
      snap.panTiltCapability === "hardware-tilt-base-yaw" ? P.statusOk
        : snap.panTiltCapability === "simulation" ? P.statusWarn : P.mutedIvory,
    ],
    [
      "TELEMETRY ACK",
      snap.ackSeq !== null ? `ack #${snap.ackSeq} / tx #${snap.sentSeq}` : "Waiting STATUS",
      snap.telemetryFresh ? P.warmIvory : P.mutedIvory,
    ],
    [
      "PI HEALTH",
      state.health.state === "ok"
        ? `${state.health.tempC !== null ? `${state.health.tempC.toFixed(1)}°C` : "OK"} · cam ${state.health.camera}`
        : state.health.state === "unsupported" ? "Not provided (/health 404)" : state.health.state.toUpperCase(),
      state.health.problems.length ? P.statusErr : P.mutedIvory,
    ],
  ];

  let y = 224;
  for (const [label, val, color] of rows) {
    g.fillStyle = P.mutedIvory;
    g.font = `600 18px ${VEIL_FONT}`;
    g.fillText(label, 48, y);
    g.fillStyle = color;
    g.font = `600 22px ${VEIL_MONO}`;
    g.fillText(val.slice(0, 34), 48, y + 30);
    g.fillStyle = "rgba(213, 168, 94, 0.16)";
    g.fillRect(48, y + 48, 500, 1.5);
    y += 66;
  }

  // Right side: Minimalist Robot Schematic Silhouette
  const rx = 710, ry = 310;
  roundRect(g, 580, 96, 268, 492, 18);
  g.fillStyle = "rgba(48, 22, 18, 0.38)";
  g.fill();
  g.strokeStyle = "rgba(213, 168, 94, 0.35)";
  g.lineWidth = 2;
  g.stroke();

  // Draw schematic RoverC / head unit
  g.strokeStyle = P.champagneGold;
  g.lineWidth = 2.5;
  // Camera head
  roundRect(g, rx - 52, ry - 150, 104, 62, 12);
  g.stroke();
  g.beginPath();
  g.arc(rx, ry - 119, 18, 0, Math.PI * 2);
  g.stroke();
  // Neck / Pan-tilt gimbal indicator
  g.beginPath();
  g.moveTo(rx, ry - 88);
  g.lineTo(rx, ry - 48);
  g.stroke();
  // Chassis body
  roundRect(g, rx - 82, ry - 48, 164, 176, 16);
  g.stroke();
  // Mecanum wheels
  for (const [wx, wy] of [[-102, -32], [82, -32], [-102, 64], [82, 64]]) {
    roundRect(g, rx + wx, ry + wy, 20, 48, 6);
    g.fillStyle = snap.driveArmed ? "rgba(213, 168, 94, 0.45)" : "rgba(213, 168, 94, 0.15)";
    g.fill();
    g.stroke();
  }
  drawVeilSeal(g, rx, ry + 40, 24);

  g.textAlign = "center";
  const driveMissing = snap.robotSource === "hardware" && state.health.state === "ok" && state.health.hardware?.drive === false;
  g.fillStyle = snap.estopLatched ? P.statusErr
    : driveMissing ? P.statusWarn
    : snap.driveArmed ? P.statusOk : P.mutedIvory;
  g.font = `700 20px ${VEIL_MONO}`;
  g.fillText(
    snap.estopLatched ? "E-STOP"
      : driveMissing ? "ROVER ABSENT"
      : snap.driveArmed ? "MOTORS ARMED" : "STANDBY",
    rx,
    ry + 180,
  );
}

/** Right Camera Control Display (896 x 640). Visual layout matches interactive 3D hit buttons. */
export function drawRightCameraDisplay(
  g: CanvasRenderingContext2D,
  snap: CockpitSnapshot,
  hoveredId: string | null,
): void {
  const W = 896, H = 640;
  g.clearRect(0, 0, W, H);
  drawVeilPanelFrame(g, W, H);

  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillStyle = P.champagneGold;
  g.font = `600 22px ${VEIL_FONT}`;
  g.fillText("CAMERA CONTROL", 48, 56);

  pill(
    g,
    W - 290,
    36,
    242,
    40,
    snap.mode === "VEIL" ? "VEIL HEAD LINK" : "DRIVE MANUAL",
    snap.mode === "VEIL" ? "gold" : "dim",
  );

  // Gimbal & Pan/Tilt Horizon Gauge
  roundRect(g, 48, 102, W - 96, 272, 18);
  g.fillStyle = "rgba(10, 6, 5, 0.85)";
  g.fill();
  g.strokeStyle = "rgba(213, 168, 94, 0.35)";
  g.lineWidth = 2;
  g.stroke();

  // Crosshair & target dot showing relative pan/tilt
  const cx = W / 2, cy = 238;
  g.strokeStyle = "rgba(213, 168, 94, 0.25)";
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(cx - 190, cy); g.lineTo(cx + 190, cy);
  g.moveTo(cx, cy - 90); g.lineTo(cx, cy + 90);
  g.stroke();
  g.beginPath(); g.arc(cx, cy, 82, 0, Math.PI * 2); g.stroke();

  const dotX = cx + (snap.headPose.yaw / 90) * 160;
  const dotY = cy + (snap.headPose.pitch / 45) * 76;
  g.beginPath();
  g.arc(dotX, dotY, 13, 0, Math.PI * 2);
  g.fillStyle = snap.mode === "VEIL" ? P.champagneGoldBright : P.warmIvory;
  g.fill();
  g.strokeStyle = P.obsidianBlack;
  g.lineWidth = 3;
  g.stroke();

  g.textAlign = "left";
  g.fillStyle = P.warmIvory;
  g.font = `600 22px ${VEIL_MONO}`;
  g.fillText(`YAW  ${snap.headPose.yaw >= 0 ? "+" : ""}${snap.headPose.yaw.toFixed(1)}°`, 76, 138);
  g.fillText(`PITCH ${snap.headPose.pitch >= 0 ? "+" : ""}${snap.headPose.pitch.toFixed(1)}°`, 76, 170);

  g.textAlign = "right";
  g.fillStyle = P.champagneGold;
  g.font = `600 20px ${VEIL_MONO}`;
  g.fillText(`ZOOM ${snap.displayZoom.toFixed(2)}×`, W - 76, 138);
  g.fillStyle = snap.lightOn ? P.statusWarn : P.mutedIvory;
  g.fillText(`LIGHT ${snap.lightOn ? `${snap.lightLevel}%` : "OFF"}`, W - 76, 170);

  g.textAlign = "center";
  g.fillStyle = P.mutedIvory;
  g.font = `500 18px ${VEIL_MONO}`;
  g.fillText(snap.panTiltLabel, cx, 350);

  // Bottom Button Grid (6 interactive targets)
  const buttons: Array<{ id: string; label: string; sub: string; active?: boolean }> = [
    { id: "cam-reset", label: "RESET", sub: "ศูนย์กลาง" },
    { id: "cam-light", label: "LIGHT", sub: snap.lightOn ? "ON" : "OFF", active: snap.lightOn },
    { id: "cam-zoom-in", label: "ZOOM +", sub: `${snap.displayZoom.toFixed(1)}×` },
    { id: "cam-zoom-out", label: "ZOOM −", sub: "มุมกว้าง" },
    { id: "cam-tilt-up", label: "TILT ↑", sub: "เงยกล้อง" },
    { id: "cam-tilt-down", label: "TILT ↓", sub: "ก้มกล้อง" },
  ];
  const cols = 3, bw = 248, bh = 96, gx = 24, gy = 18;
  const x0 = 48, y0 = 402;
  buttons.forEach((b, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const bx = x0 + col * (bw + gx);
    const by = y0 + row * (bh + gy);
    const hovered = hoveredId === b.id;
    roundRect(g, bx, by, bw, bh, 16);
    g.fillStyle = hovered ? "rgba(213, 168, 94, 0.28)"
      : b.active ? "rgba(213, 168, 94, 0.16)"
      : "rgba(48, 22, 18, 0.45)";
    g.fill();
    g.strokeStyle = hovered || b.active ? P.champagneGoldBright : P.champagneGoldDim;
    g.lineWidth = hovered ? 3 : 2;
    g.stroke();
    g.textAlign = "center";
    g.fillStyle = P.warmIvory;
    g.font = `700 24px ${VEIL_FONT}`;
    g.fillText(b.label, bx + bw / 2, by + 36);
    g.fillStyle = P.mutedIvory;
    g.font = `500 18px ${VEIL_FONT}`;
    g.fillText(b.sub, bx + bw / 2, by + 68);
  });
}

/** Side Wall Information Display (768 x 512). */
export function drawSideWallDisplay(
  g: CanvasRenderingContext2D,
  side: "left" | "right",
  snap: CockpitSnapshot,
  wireLines: string[],
): void {
  const W = 768, H = 512;
  g.clearRect(0, 0, W, H);
  drawVeilPanelFrame(g, W, H, { bgTop: "#1B0F0D", bgBot: "#0C0605" });

  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillStyle = P.champagneGold;
  g.font = `600 22px ${VEIL_FONT}`;
  g.fillText(side === "left" ? "SAFETY & FAILSAFE MATRIX" : "PROTOCOL WIRE TELEMETRY", 44, 54);

  if (side === "left") {
    const items = [
      ["COMMAND RATE", "20 Hz · Protocol v1", P.warmIvory],
      ["WATCHDOG FAILSAFE", "300 ms auto-stop + RoverC I2C", P.statusOk],
      ["SPEED GEAR", snap.speedMode === 2 ? "GEAR 2 · 100% POWER" : "GEAR 1 · 50% PRECISION", P.champagneGold],
      ["EMERGENCY STOP", snap.estopLatched ? "LATCHED — MOTORS LOCKED" : "ARMED & READY", snap.estopLatched ? P.statusErr : P.statusOk],
      ["OPERATION MODE", snap.mode === "VEIL" ? "VEIL EMBODIED HEAD LINK" : "DRIVE CONSOLE CONTROL", P.warmIvory],
    ];
    let y = 124;
    for (const [k, v, c] of items) {
      g.fillStyle = P.mutedIvory;
      g.font = `600 18px ${VEIL_FONT}`;
      g.fillText(k, 44, y);
      g.fillStyle = c;
      g.font = `600 23px ${VEIL_MONO}`;
      g.fillText(v, 44, y + 30);
      y += 74;
    }
  } else {
    const recent = wireLines.slice(-7);
    if (!recent.length) {
      g.fillStyle = P.mutedIvory;
      g.font = `500 22px ${VEIL_MONO}`;
      g.fillText("Waiting for WebSocket frames…", 44, 140);
    } else {
      let y = 118;
      for (const line of recent) {
        g.fillStyle = line.startsWith("TX") ? P.champagneGold : line.startsWith("RX") ? P.statusOk : P.mutedIvory;
        g.font = `500 20px ${VEIL_MONO}`;
        g.fillText(line.slice(0, 48), 44, y);
        y += 50;
      }
    }
  }
}

function drawControllerIcon(
  g: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  side: "left" | "right",
  hand: HandInputSnapshot,
): void {
  g.save();
  g.translate(cx, cy);

  // Tracking halo ring
  g.beginPath();
  g.ellipse(0, -54, 58, 36, 0, 0, Math.PI * 2);
  g.strokeStyle = hand.grip ? P.statusOk : P.champagneGold;
  g.lineWidth = hand.grip ? 5 : 3.5;
  g.stroke();

  // Body & Grip stem
  roundRect(g, -28, -42, 56, 128, 22);
  g.fillStyle = hand.present ? "#261512" : "#180E0C";
  g.fill();
  g.strokeStyle = hand.present ? P.champagneGold : P.champagneGoldDim;
  g.lineWidth = 2.5;
  g.stroke();

  // Grip highlight strip
  const gripX = side === "left" ? 20 : -30;
  roundRect(g, gripX, 16, 10, 48, 5);
  g.fillStyle = hand.grip ? P.statusOk : "rgba(213, 168, 94, 0.35)";
  g.fill();

  // Trigger highlight
  roundRect(g, -12, -52, 24, 14, 5);
  g.fillStyle = hand.trigger ? P.champagneGoldBright : "rgba(213, 168, 94, 0.35)";
  g.fill();

  // Thumbstick pad + live dot
  g.beginPath();
  g.arc(0, -14, 18, 0, Math.PI * 2);
  g.fillStyle = "#100A09";
  g.fill();
  g.strokeStyle = P.champagneGoldDim;
  g.lineWidth = 2;
  g.stroke();
  g.beginPath();
  g.arc(hand.stickX * 10, -14 + hand.stickY * 10, 7, 0, Math.PI * 2);
  g.fillStyle = Math.hypot(hand.stickX, hand.stickY) > 0.15 ? P.statusOk : P.warmIvory;
  g.fill();

  // Face buttons (X/Y on left, A/B on right)
  const b1 = side === "left" ? "X" : "A";
  const b2 = side === "left" ? "Y" : "B";
  for (const [bx, by, label, active] of [
    [-13, 24, b1, hand.btnPrimary],
    [13, 42, b2, hand.btnSecondary],
  ] as const) {
    g.beginPath();
    g.arc(bx, by, 10, 0, Math.PI * 2);
    g.fillStyle = active ? (label === "Y" ? P.statusErr : P.champagneGoldBright) : "#301612";
    g.fill();
    g.strokeStyle = P.champagneGold;
    g.lineWidth = 1.5;
    g.stroke();
    g.fillStyle = active ? P.obsidianBlack : P.warmIvory;
    g.font = `700 13px ${VEIL_FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(label, bx, by + 1);
  }
  g.restore();
}

/** 3D PICO 4 Controls & Live Button Mapping Guide (1280 x 560). */
export function drawVRControlsGuide(
  g: CanvasRenderingContext2D,
  snap: CockpitSnapshot,
  diag: XRControllerDiag,
  hoveredId: string | null,
): void {
  const W = 1280, H = 560;
  g.clearRect(0, 0, W, H);
  drawVeilPanelFrame(g, W, H, { radius: 24, bgTop: "#1C100E", bgBot: "#0B0605" });

  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillStyle = P.champagneGold;
  g.font = `700 24px ${VEIL_FONT}`;
  g.fillText("PICO 4 VR CONTROLS · ผังควบคุมบนคอนโทรลเลอร์", 46, 52);

  // Close button top-right (aligned with hit target controls-close)
  const closeHover = hoveredId === "controls-close";
  roundRect(g, W - 180, 26, 134, 48, 12);
  g.fillStyle = closeHover ? "rgba(213, 168, 94, 0.28)" : "rgba(48, 22, 18, 0.6)";
  g.fill();
  g.strokeStyle = closeHover ? P.champagneGoldBright : P.champagneGoldDim;
  g.lineWidth = 2;
  g.stroke();
  g.textAlign = "center";
  g.fillStyle = P.warmIvory;
  g.font = `700 20px ${VEIL_FONT}`;
  g.fillText("ปิด  ✕", W - 113, 50);

  // Left & Right controller blocks
  drawControllerIcon(g, 135, 250, "left", diag.left);
  drawControllerIcon(g, 745, 250, "right", diag.right);

  const drawCallouts = (
    x: number,
    heading: string,
    items: Array<[string, string, boolean]>,
  ) => {
    g.textAlign = "left";
    g.fillStyle = P.warmIvory;
    g.font = `700 22px ${VEIL_FONT}`;
    g.fillText(heading, x, 118);
    let y = 166;
    for (const [key, desc, active] of items) {
      roundRect(g, x, y - 18, 110, 34, 8);
      g.fillStyle = active ? P.champagneGold : "rgba(213, 168, 94, 0.14)";
      g.fill();
      g.strokeStyle = P.champagneGold;
      g.lineWidth = 1.5;
      g.stroke();
      g.textAlign = "center";
      g.fillStyle = active ? P.obsidianBlack : P.champagneGoldBright;
      g.font = `700 17px ${VEIL_MONO}`;
      g.fillText(key, x + 55, y);

      g.textAlign = "left";
      g.fillStyle = active ? P.warmIvory : P.mutedIvory;
      g.font = `500 19px ${VEIL_FONT}`;
      g.fillText(desc, x + 124, y);
      y += 54;
    }
  };

  drawCallouts(230, "LEFT HAND (มือซ้าย)", [
    ["STICK", "เดินหน้า / ถอย / เลี้ยว", Math.hypot(diag.left.stickX, diag.left.stickY) > 0.15],
    ["GRIP", "Dead-man (บีบค้างเพื่อขับ)", diag.left.grip],
    ["TRIGGER", "ชี้เลเซอร์กดปุ่มบนห้อง 3D", diag.left.trigger],
    ["X", "สลับโหมด DRIVE ↔ VEIL", diag.left.btnPrimary],
    ["Y", "EMERGENCY STOP (หยุดทันที)", diag.left.btnSecondary],
  ]);

  drawCallouts(840, "RIGHT HAND (มือขวา)", [
    ["STICK", "เลี้ยวซ้าย / ขวา (เมื่อบีบ Grip)", Math.hypot(diag.right.stickX, diag.right.stickY) > 0.15],
    ["GRIP", "Dead-man (บีบค้างเพื่อขับ)", diag.right.grip],
    ["TRIGGER", "ชี้เลเซอร์กดปุ่มบนห้อง 3D", diag.right.trigger],
    ["A", "เปิด / ปิด ไฟหุ่นยนต์ (LIGHT)", diag.right.btnPrimary],
    ["B", "RECENTER (จัดมุมมองตรงหน้า)", diag.right.btnSecondary],
  ]);

  // Bottom live feedback strip
  g.fillStyle = "rgba(213, 168, 94, 0.18)";
  g.fillRect(46, H - 84, W - 92, 1.5);
  const gripLabel = diag.gripHeld ? "GRIP: ARMED" : "GRIP: RELEASED (SAFE)";
  pill(g, 46, H - 68, 250, 42, gripLabel, diag.gripHeld ? "ok" : "dim");
  pill(
    g,
    312,
    H - 68,
    240,
    42,
    `MODE: ${snap.mode}`,
    snap.mode === "VEIL" ? "gold" : "dim",
  );
  pill(
    g,
    568,
    H - 68,
    270,
    42,
    snap.estopLatched ? "E-STOP LATCHED" : `GEAR ${snap.speedMode} READY`,
    snap.estopLatched ? "err" : "ok",
  );
  g.textAlign = "right";
  g.fillStyle = P.mutedIvory;
  g.font = `500 18px ${VEIL_MONO}`;
  g.fillText(
    snap.xrPresenting
      ? `XR HANDS: ${diag.connectedHands.join("+") || "WAIT"}`
      : "DESKTOP SIM · WASD / MOUSE / H: TOGGLE",
    W - 46,
    H - 46,
  );
}

/** 3D Guided Cockpit Tour Card (1280 x 520). */
export function drawTourCard(
  g: CanvasRenderingContext2D,
  stop: TourStop,
  stepIndex: number,
  totalStops: number,
  hoveredId: string | null,
): void {
  const W = 1280, H = 520;
  g.clearRect(0, 0, W, H);
  drawVeilPanelFrame(g, W, H, { radius: 24, bgTop: "#221210", bgBot: "#0B0605" });

  // Step progress indicator dots top-right
  for (let i = 0; i < totalStops; i++) {
    const dx = W - 260 + i * 32;
    g.beginPath();
    g.arc(dx, 52, i === stepIndex ? 9 : 6, 0, Math.PI * 2);
    g.fillStyle = i === stepIndex ? P.champagneGoldBright : "rgba(213, 168, 94, 0.28)";
    g.fill();
  }

  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillStyle = P.champagneGold;
  g.font = `600 22px ${VEIL_FONT}`;
  g.fillText(`VEIL GUIDED TOUR · ${stepIndex + 1} / ${totalStops}`, 48, 52);

  g.fillStyle = P.warmIvory;
  g.font = `700 36px ${VEIL_FONT}`;
  g.fillText(stop.title, 48, 108);

  g.fillStyle = P.champagneGoldBright;
  g.font = `600 24px ${VEIL_FONT}`;
  g.fillText(stop.subtitle, 48, 152);

  g.fillStyle = "rgba(213, 168, 94, 0.22)";
  g.fillRect(48, 184, W - 96, 1.5);

  let y = 232;
  for (const line of stop.body) {
    g.fillStyle = P.champagneGold;
    g.beginPath();
    g.arc(58, y, 5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = P.warmIvory;
    g.font = `500 24px ${VEIL_FONT}`;
    g.fillText(line, 80, y);
    y += 50;
  }

  // 3 Interactive buttons: PREV, NEXT, EXIT (aligned with cockpitRoom hit planes)
  const btns: Array<{ id: string; label: string; x: number; w: number; accent?: boolean }> = [
    { id: "tour-prev", label: "◀  ก่อนหน้า (PREV)", x: 48, w: 340 },
    { id: "tour-next", label: stepIndex === totalStops - 1 ? "เริ่มใหม่  ↻" : "ถัดไป (NEXT)  ▶", x: 416, w: 448, accent: true },
    { id: "tour-exit", label: "ปิดทัวร์ (EXIT)", x: 892, w: 340 },
  ];
  const by = H - 102, bh = 68;
  for (const b of btns) {
    const hovered = hoveredId === b.id;
    roundRect(g, b.x, by, b.w, bh, 14);
    g.fillStyle = hovered ? "rgba(213, 168, 94, 0.35)"
      : b.accent ? "rgba(213, 168, 94, 0.18)" : "rgba(48, 22, 18, 0.55)";
    g.fill();
    g.strokeStyle = hovered || b.accent ? P.champagneGoldBright : P.champagneGoldDim;
    g.lineWidth = hovered ? 3 : 2;
    g.stroke();
    g.textAlign = "center";
    g.fillStyle = P.warmIvory;
    g.font = `700 23px ${VEIL_FONT}`;
    g.fillText(b.label, b.x + b.w / 2, by + bh / 2 + 1);
  }
}

/** Compact floating VR Lower HUD strip (visible only in WebXR session). */
export function drawInVRHud(
  g: CanvasRenderingContext2D,
  snap: CockpitSnapshot,
  diag: XRControllerDiag,
): void {
  const W = 1024, H = 176;
  g.clearRect(0, 0, W, H);
  roundRect(g, 4, 4, W - 8, H - 8, 26);
  g.fillStyle = "rgba(16, 10, 9, 0.88)";
  g.fill();
  g.strokeStyle = snap.estopLatched ? P.statusErr : "rgba(213, 168, 94, 0.65)";
  g.lineWidth = 2.5;
  g.stroke();

  pill(g, 24, 24, 210, 44, `MODE: ${snap.mode}`, snap.mode === "VEIL" ? "gold" : "dim");
  pill(
    g,
    248,
    24,
    240,
    44,
    snap.estopLatched ? "E-STOP LATCHED" : diag.gripHeld ? "GRIP ARMED" : "GRIP SAFE",
    snap.estopLatched ? "err" : diag.gripHeld ? "ok" : "dim",
  );
  pill(g, 502, 24, 175, 44, `GEAR ${snap.speedMode}`, "gold");
  const batt = snap.batteryV !== null && snap.batteryV > 0.1 ? `${snap.batteryV.toFixed(2)}V` : "BATT N/A";
  pill(g, 692, 24, 308, 44, `${batt} · ${snap.fps || "--"} FPS`, snap.connected ? "ok" : "err");

  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = P.warmIvory;
  g.font = `500 22px ${VEIL_FONT}`;
  g.fillText(
    "L: Grip+Stick ขับ · Trigger กด 3D · X โหมด · Y E-STOP   |   R: A ไฟ · B Recenter",
    W / 2,
    122,
  );
}
