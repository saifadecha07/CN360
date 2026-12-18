/**
 * High-contrast, VEIL-styled Canvas2D renderers for the 3D cockpit displays.
 * Designed for legibility at VR angular resolution (1.5 m – 3.6 m viewing distance).
 * Subtle Thai Futurism: Obsidian / Dark Wine / Deep Burgundy / Crimson / Imperial Gold.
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
  drawOrnamentalDivider,
  drawSubtleThaiEngraving,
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
  g.save();
  const colors = {
    ok: { bg: "rgba(126, 211, 155, 0.14)", border: P.statusOk, fg: P.statusOk },
    warn: { bg: "rgba(229, 185, 103, 0.16)", border: P.statusWarn, fg: P.statusWarn },
    err: { bg: "rgba(165, 30, 50, 0.42)", border: P.statusErr, fg: "#FFE0DC" },
    gold: { bg: "rgba(88, 15, 32, 0.40)", border: P.imperialGold, fg: P.champagne },
    dim: { bg: "rgba(16, 13, 14, 0.72)", border: P.antiqueGold, fg: P.mutedIvory },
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
  g.restore();
}

/** Draw a small Prajam Yam four-point diamond glyph centered at (cx, cy). */
function drawDiamondPip(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string): void {
  g.save();
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(cx, cy - r);
  g.lineTo(cx + r, cy);
  g.lineTo(cx, cy + r);
  g.lineTo(cx - r, cy);
  g.closePath();
  g.stroke();
  g.beginPath();
  g.arc(cx, cy, r * 0.28, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/** Main Panoramic Screen fallback when video track is not active (DRIVE mode only). */
export function drawMainFallback(
  g: CanvasRenderingContext2D,
  snap: CockpitSnapshot,
  videoState: AppState["video"],
): void {
  const W = 1280, H = 640;
  const grad = g.createRadialGradient(W / 2, H / 2, 36, W / 2, H / 2, W * 0.64);
  grad.addColorStop(0, "#261117");
  grad.addColorStop(0.55, "#150C0E");
  grad.addColorStop(1, "#100D0E");
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);

  // Calibrated operator reticle grid + faint Thai lattice engraving
  g.strokeStyle = "rgba(152, 115, 61, 0.055)";
  g.lineWidth = 1;
  for (let x = 64; x < W; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
  for (let y = 64; y < H; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  drawSubtleThaiEngraving(g, 64, 64, W - 128, H - 128, 128, "rgba(201, 164, 92, 0.038)");

  // Center optical alignment ring + 4-axis Prajam Yam ticks
  const cx = W / 2, cy = 304, r = 152;
  g.strokeStyle = "rgba(201, 164, 92, 0.16)";
  g.lineWidth = 1.4;
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.moveTo(cx - 216, cy); g.lineTo(cx + 216, cy);
  g.moveTo(cx, cy - 114); g.lineTo(cx, cy + 114);
  g.stroke();
  for (const [tx, ty] of [[cx, cy - r], [cx + r, cy], [cx, cy + r], [cx - r, cy]]) {
    drawDiamondPip(g, tx, ty, 5.5, "rgba(201, 164, 92, 0.34)");
  }

  drawCornerBrackets(g, 34, 34, W - 68, H - 68, 36, "rgba(201, 164, 92, 0.56)");

  // Top-left / top-right DRIVE cockpit telemetry strip (never VEIL embodiment header)
  pill(g, 56, 48, 340, 40, "DRIVE COCKPIT · EXTERNAL VIEW", "gold");
  const gearTone = snap.estopLatched ? "err" : snap.driveArmed ? "ok" : "dim";
  const gearText = snap.estopLatched
    ? "E-STOP LATCHED"
    : `GEAR ${snap.speedMode} (${snap.speedMode === 2 ? "100%" : "50%"}) · TILT ${snap.manualCamera.pitch >= 0 ? "+" : ""}${snap.manualCamera.pitch.toFixed(0)}°`;
  pill(g, W - 436, 48, 380, 40, gearText, gearTone);

  const sourceTag =
    snap.robotSource === "mock" ? "SIMULATED ROBOT · NO VIDEO STREAM"
      : videoState.state === "connecting" || videoState.state === "reconnecting" ? "CONNECTING CAMERA STREAM…"
      : videoState.state === "unauthorized" ? "CAMERA AUTH REQUIRED"
      : videoState.state === "offline" ? "CAMERA OFFLINE · NO SIGNAL"
      : "NO VIDEO SIGNAL";

  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = P.warmIvory;
  g.font = `700 44px ${VEIL_FONT}`;
  g.fillText("DRIVE · OPERATOR CAMERA MONITOR", W / 2, 246);

  g.fillStyle = P.champagne;
  g.font = `600 24px ${VEIL_MONO}`;
  g.fillText(sourceTag, W / 2, 314);

  drawOrnamentalDivider(g, W / 2 - 220, 344, 440, "rgba(201, 164, 92, 0.34)");

  const detail =
    snap.robotSource === "mock"
      ? "Mock WebSocket telemetry active · Use console or WASD to drive · Connect Pi + MediaMTX for live video"
      : (videoState.error ?? "Waiting for WebRTC WHEP stream from /cam/whep").slice(0, 90);
  g.fillStyle = P.mutedIvory;
  g.font = `400 20px ${VEIL_FONT}`;
  g.fillText(detail, W / 2, 380);

  if (snap.estopLatched) {
    pill(g, W / 2 - 190, 456, 380, 52, "EMERGENCY STOP LATCHED", "err");
  } else {
    pill(
      g,
      W / 2 - 210,
      456,
      420,
      48,
      `COCKPIT: ${snap.mode} · ${snap.runtimeLabel}`,
      "dim",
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
  drawVeilPanelFrame(g, W, H, { radius: 16, bgTop: "#241015", bgBot: "#100D0E" });

  // Left: Mode-specific cockpit identifier
  drawVeilSeal(g, 76, 86, 26);
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillStyle = P.warmIvory;
  g.font = `600 30px ${VEIL_FONT}`;
  g.fillText(snap.mode === "DRIVE" ? "DRIVE COCKPIT" : "VEIL", 120, 74);
  g.fillStyle = P.imperialGold;
  g.font = `500 17px ${VEIL_FONT}`;
  g.fillText(snap.mode === "DRIVE" ? "EXTERNAL OPERATOR STATION" : "EMBODIED PERCEPTION", 120, 108);

  // Center: Title + Mode Indicator
  g.textAlign = "center";
  g.fillStyle = P.warmIvory;
  g.font = `600 36px ${VEIL_FONT}`;
  g.fillText(snap.mode === "DRIVE" ? "ห้องควบคุมหุ่นยนต์ 360°" : "ห้องรับรู้มุมมองหุ่นยนต์ VEIL", W / 2, 60);
  g.fillStyle = P.mutedIvory;
  g.font = `500 20px ${VEIL_FONT}`;
  g.fillText(`${robotName} · CN360 Robotics Platform`, W / 2, 104);

  // Mode Tabs visual summary at bottom center
  const driveActive = snap.mode === "DRIVE";
  const tabW = 240, tabH = 66, gap = 18;
  const startX = W / 2 - tabW - gap / 2;
  const tabY = 154;

  const paintModeTab = (x: number, active: boolean, title: string, sub: string) => {
    roundRect(g, x, tabY, tabW, tabH, 12);
    if (active) {
      const activeGrad = g.createLinearGradient(0, tabY, 0, tabY + tabH);
      activeGrad.addColorStop(0, "rgba(165, 30, 50, 0.56)");
      activeGrad.addColorStop(1, "rgba(88, 15, 32, 0.90)");
      g.fillStyle = activeGrad;
    } else {
      g.fillStyle = "rgba(16, 13, 14, 0.65)";
    }
    g.fill();
    g.strokeStyle = active ? P.imperialGold : P.antiqueGold;
    g.lineWidth = active ? 2.5 : 1.5;
    g.stroke();

    if (active) {
      g.fillStyle = P.champagne;
      g.fillRect(x + 28, tabY + 3, tabW - 56, 3);
    }

    g.fillStyle = active ? P.warmIvory : P.mutedIvory;
    g.font = `700 24px ${VEIL_FONT}`;
    g.fillText(title, x + tabW / 2, tabY + 25);
    g.fillStyle = active ? P.champagne : P.mutedIvory;
    g.font = `400 16px ${VEIL_FONT}`;
    g.fillText(sub, x + tabW / 2, tabY + 49);
  };

  paintModeTab(startX, driveActive, "DRIVE", "ควบคุมผ่านห้องขับ");
  paintModeTab(W / 2 + gap / 2, !driveActive, "VEIL", "ผสานมุมมองหุ่นยนต์");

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
  g.fillStyle = P.champagne;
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
  drawVeilPanelFrame(g, W, H, { radius: 14, bgTop: "#220F14", bgBot: "#100D0E" });

  drawDiamondPip(g, 56, 56, 7, P.imperialGold);
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillStyle = P.imperialGold;
  g.font = `600 22px ${VEIL_FONT}`;
  g.fillText("ROBOT STATUS", 76, 56);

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
      snap.panTiltCapability === "hardware-pan-tilt" ? P.statusOk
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

  g.textAlign = "left";
  let y = 224;
  for (const [label, val, color] of rows) {
    g.fillStyle = P.mutedIvory;
    g.font = `600 18px ${VEIL_FONT}`;
    g.fillText(label, 48, y);
    g.fillStyle = color;
    g.font = `600 22px ${VEIL_MONO}`;
    g.fillText(val.slice(0, 34), 48, y + 30);
    g.fillStyle = "rgba(152, 115, 61, 0.22)";
    g.fillRect(48, y + 48, 500, 1.5);
    y += 66;
  }

  // Right side: Minimalist Robot Schematic Silhouette inside Dark Wine glass inset
  const rx = 710, ry = 310;
  roundRect(g, 580, 96, 268, 492, 12);
  g.fillStyle = "rgba(41, 16, 22, 0.54)";
  g.fill();
  g.strokeStyle = "rgba(152, 115, 61, 0.45)";
  g.lineWidth = 2;
  g.stroke();
  drawCornerBrackets(g, 592, 108, 244, 468, 14, "rgba(201, 164, 92, 0.48)");

  // Draw schematic RoverC / head unit
  g.strokeStyle = P.imperialGold;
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
    g.fillStyle = snap.driveArmed ? "rgba(165, 30, 50, 0.55)" : "rgba(201, 164, 92, 0.16)";
    g.fill();
    g.stroke();
  }
  drawVeilSeal(g, rx, ry + 40, 24);

  g.textAlign = "center";
  const driveMissing = snap.robotSource === "hardware" && state.health.state === "ok" && state.health.hardware?.drive === false;
  g.fillStyle = snap.estopLatched ? P.statusErr
    : driveMissing ? P.statusWarn
    : snap.driveArmed ? P.statusOk : P.champagne;
  g.font = `700 20px ${VEIL_MONO}`;
  g.fillText(
    snap.estopLatched ? "E-STOP"
      : driveMissing ? "ROVER ABSENT"
      : snap.driveArmed ? "MOTORS ARMED" : "STANDBY",
    rx,
    ry + 180,
  );
}

/** Right camera status display (896 x 640). */
export function drawRightCameraDisplay(
  g: CanvasRenderingContext2D,
  snap: CockpitSnapshot,
): void {
  const W = 896, H = 640;
  g.clearRect(0, 0, W, H);
  drawVeilPanelFrame(g, W, H, { radius: 14, bgTop: "#220F14", bgBot: "#100D0E" });

  drawDiamondPip(g, 56, 56, 7, P.imperialGold);
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillStyle = P.imperialGold;
  g.font = `600 22px ${VEIL_FONT}`;
  g.fillText("CAMERA STATUS", 76, 56);

  pill(
    g,
    W - 290,
    36,
    242,
    40,
    snap.mode === "VEIL" ? (snap.headLinked ? "HEAD FOLLOW ACTIVE" : "VIEW ONLY") : "DRIVE MANUAL",
    snap.mode === "VEIL" && !snap.driveArmed ? "gold" : "dim",
  );

  // Gimbal & Pan/Tilt Horizon Gauge
  roundRect(g, 48, 102, W - 96, 272, 12);
  g.fillStyle = "rgba(16, 13, 14, 0.88)";
  g.fill();
  g.strokeStyle = "rgba(152, 115, 61, 0.45)";
  g.lineWidth = 2;
  g.stroke();

  // Crosshair & target dot showing relative pan/tilt
  const cx = W / 2, cy = 238;
  g.strokeStyle = "rgba(201, 164, 92, 0.28)";
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(cx - 190, cy); g.lineTo(cx + 190, cy);
  g.moveTo(cx, cy - 90); g.lineTo(cx, cy + 90);
  g.stroke();
  g.beginPath(); g.arc(cx, cy, 82, 0, Math.PI * 2); g.stroke();
  for (const [tx, ty] of [[cx, cy - 82], [cx + 82, cy], [cx, cy + 82], [cx - 82, cy]]) {
    drawDiamondPip(g, tx, ty, 4, "rgba(201, 164, 92, 0.45)");
  }

  const dialYaw = ((snap.headPose.yaw % 360) + 540) % 360 - 180;
  const dotX = cx + (dialYaw / 180) * 160;
  const dotY = cy + (snap.headPose.pitch / 45) * 76;
  g.beginPath();
  g.arc(dotX, dotY, 13, 0, Math.PI * 2);
  g.fillStyle = snap.mode === "VEIL" ? P.champagne : P.warmIvory;
  g.fill();
  g.strokeStyle = P.obsidianBlack;
  g.lineWidth = 3;
  g.stroke();

  g.textAlign = "left";
  g.fillStyle = P.warmIvory;
  g.font = `600 22px ${VEIL_MONO}`;
  g.fillText(`TARGET YAW  ${snap.headPose.yaw >= 0 ? "+" : ""}${snap.headPose.yaw.toFixed(1)}°`, 76, 138);
  g.fillText(`PITCH ${snap.headPose.pitch >= 0 ? "+" : ""}${snap.headPose.pitch.toFixed(1)}°`, 76, 170);

  g.textAlign = "right";
  g.fillStyle = P.imperialGold;
  g.font = `600 20px ${VEIL_MONO}`;
  g.fillText(`ZOOM ${snap.displayZoom.toFixed(2)}×`, W - 76, 138);
  g.fillStyle = snap.lightOn ? P.statusWarn : P.mutedIvory;
  g.fillText(`LIGHT ${snap.lightOn ? "ON" : "OFF"}`, W - 76, 170);

  g.textAlign = "center";
  g.fillStyle = P.mutedIvory;
  g.font = `500 18px ${VEIL_MONO}`;
  g.fillText(snap.panTiltLabel, cx, 350);

  drawOrnamentalDivider(g, 80, 404, W - 160, "rgba(201, 164, 92, 0.28)");

  g.fillStyle = P.warmIvory;
  g.font = `600 24px ${VEIL_FONT}`;
  g.fillText("ปรับกล้อง ซูม และไฟที่แผงด้านขวาของโต๊ะ", cx, 458);
  g.fillStyle = P.mutedIvory;
  g.font = `500 20px ${VEIL_FONT}`;
  g.fillText("หันซ้าย / ขวาใช้ชุดขับหมุนตัวหุ่น", cx, 508);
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
  drawVeilPanelFrame(g, W, H, { radius: 14, bgTop: "#241015", bgBot: "#100D0E" });

  drawDiamondPip(g, 52, 54, 7, P.imperialGold);
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillStyle = P.imperialGold;
  g.font = `600 22px ${VEIL_FONT}`;
  g.fillText(side === "left" ? "SAFETY & FAILSAFE MATRIX" : "PROTOCOL WIRE TELEMETRY", 72, 54);
  drawOrnamentalDivider(g, 44, 84, W - 88, "rgba(201, 164, 92, 0.26)");

  if (side === "left") {
    const items = [
      ["COMMAND RATE", "20 Hz · Protocol v1", P.warmIvory],
      ["WATCHDOG FAILSAFE", "300 ms auto-stop + RoverC I2C", P.statusOk],
      ["SPEED GEAR", snap.speedMode === 2 ? "GEAR 2 · 100% POWER" : "GEAR 1 · 50% PRECISION", P.champagne],
      ["EMERGENCY STOP", snap.estopLatched ? "LATCHED — MOTORS LOCKED" : "ARMED & READY", snap.estopLatched ? P.statusErr : P.statusOk],
      ["OPERATION MODE", snap.mode === "VEIL" ? "VEIL EMBODIMENT" : "DRIVE CONSOLE CONTROL", P.warmIvory],
    ];
    let y = 128;
    for (const [k, v, c] of items) {
      g.fillStyle = P.mutedIvory;
      g.font = `600 18px ${VEIL_FONT}`;
      g.fillText(k, 44, y);
      g.fillStyle = c;
      g.font = `600 23px ${VEIL_MONO}`;
      g.fillText(v, 44, y + 30);
      y += 72;
    }
  } else {
    const recent = wireLines.slice(-7);
    if (!recent.length) {
      g.fillStyle = P.mutedIvory;
      g.font = `500 22px ${VEIL_MONO}`;
      g.fillText("Waiting for WebSocket frames…", 44, 142);
    } else {
      let y = 124;
      for (const line of recent) {
        g.fillStyle = line.startsWith("TX") ? P.champagne : line.startsWith("RX") ? P.statusOk : P.mutedIvory;
        g.font = `500 20px ${VEIL_MONO}`;
        g.fillText(line.slice(0, 48), 44, y);
        y += 49;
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
  g.strokeStyle = hand.grip ? P.statusOk : P.imperialGold;
  g.lineWidth = hand.grip ? 5 : 3.5;
  g.stroke();

  // Body & Grip stem
  roundRect(g, -28, -42, 56, 128, 22);
  g.fillStyle = hand.present ? "#291016" : "#180D10";
  g.fill();
  g.strokeStyle = hand.present ? P.imperialGold : P.antiqueGold;
  g.lineWidth = 2.5;
  g.stroke();

  // Grip highlight strip
  const gripX = side === "left" ? 20 : -30;
  roundRect(g, gripX, 16, 10, 48, 5);
  g.fillStyle = hand.grip ? P.statusOk : "rgba(201, 164, 92, 0.35)";
  g.fill();

  // Trigger highlight
  roundRect(g, -12, -52, 24, 14, 5);
  g.fillStyle = hand.trigger ? P.champagne : "rgba(201, 164, 92, 0.35)";
  g.fill();

  // Thumbstick pad + live dot
  g.beginPath();
  g.arc(0, -14, 18, 0, Math.PI * 2);
  g.fillStyle = P.obsidianBlack;
  g.fill();
  g.strokeStyle = P.antiqueGold;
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
    g.fillStyle = active ? (label === "Y" ? P.crimson : P.champagne) : P.darkWine;
    g.fill();
    g.strokeStyle = P.imperialGold;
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
  drawVeilPanelFrame(g, W, H, { radius: 16, bgTop: "#241015", bgBot: "#100D0E" });

  drawDiamondPip(g, 56, 52, 7, P.imperialGold);
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillStyle = P.champagne;
  g.font = `700 24px ${VEIL_FONT}`;
  g.fillText("PICO 4 VR CONTROLS · ผังควบคุมบนคอนโทรลเลอร์", 76, 52);

  // Close button top-right (aligned with hit target controls-close)
  const closeHover = hoveredId === "controls-close";
  roundRect(g, W - 180, 26, 134, 48, 8);
  g.fillStyle = closeHover ? "rgba(165, 30, 50, 0.56)" : "rgba(41, 16, 22, 0.78)";
  g.fill();
  g.strokeStyle = closeHover ? P.champagne : P.antiqueGold;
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
      roundRect(g, x, y - 18, 110, 34, 6);
      g.fillStyle = active ? P.crimson : "rgba(41, 16, 22, 0.75)";
      g.fill();
      g.strokeStyle = active ? P.champagne : P.imperialGold;
      g.lineWidth = 1.5;
      g.stroke();
      g.textAlign = "center";
      g.fillStyle = active ? P.warmIvory : P.champagne;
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
    ["STICK", "เดินหน้า / ถอย / สไลด์ข้าง (RoverC)", Math.hypot(diag.left.stickX, diag.left.stickY) > 0.15],
    ["GRIP", "บีบค้างเพื่อขับ ปล่อย = หยุด", diag.left.grip],
    ["TRIGGER", "ชี้เลเซอร์กดปุ่มบนห้อง 3D", diag.left.trigger],
    ["X", "สลับโหมด DRIVE ↔ VEIL", diag.left.btnPrimary],
    ["Y", "EMERGENCY STOP (หยุดทันที)", diag.left.btnSecondary],
  ]);

  drawCallouts(840, "RIGHT HAND (มือขวา)", [
    ["STICK", "Grip + ซ้าย/ขวา = หมุนตัว · DRIVE: เงย/ก้มกล้อง", Math.hypot(diag.right.stickX, diag.right.stickY) > 0.15],
    ["GRIP", "บีบค้างเพื่อขับ ปล่อย = หยุด", diag.right.grip],
    ["TRIGGER", "ชี้เลเซอร์กดปุ่มบนห้อง 3D", diag.right.trigger],
    ["A", "เปิด / ปิด ไฟหุ่นยนต์ (LIGHT)", diag.right.btnPrimary],
    ["B", "RECENTER (จัดมุมมองตรงหน้า)", diag.right.btnSecondary],
  ]);

  // Bottom live feedback strip
  drawOrnamentalDivider(g, 46, H - 86, W - 92, "rgba(201, 164, 92, 0.28)");
  const gripLabel = diag.gripHeld ? "GRIP: ARMED" : "GRIP: RELEASED (SAFE)";
  pill(g, 46, H - 68, 250, 42, gripLabel, diag.gripHeld ? "ok" : "dim");
  pill(
    g,
    312,
    H - 68,
    255,
    42,
    snap.mode === "VEIL" ? "VEIL · VISOR TRACKING" : "MODE: DRIVE",
    snap.mode === "VEIL" ? "gold" : "dim",
  );
  pill(
    g,
    582,
    H - 68,
    255,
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
  g: CanvasRenderingContext2D, stop: TourStop, stepIndex: number, totalStops: number,
  hoveredId: string | null, urgent: boolean,
): void {
  const W = 1280, H = 520;
  g.clearRect(0, 0, W, H);
  drawVeilPanelFrame(g, W, H, {
    radius: 16,
    bgTop: urgent ? "#361119" : "#261015",
    bgBot: "#100D0E",
    highlight: urgent ? P.statusErr : "rgba(201, 164, 92, 0.65)",
  });

  drawDiamondPip(g, 58, 66, 7.5, urgent ? P.statusErr : P.imperialGold);
  g.textAlign = "left";
  g.textBaseline = "middle";
  g.fillStyle = urgent ? P.statusErr : P.imperialGold;
  g.font = `600 28px ${VEIL_FONT}`;
  g.fillText(stepIndex < 0 ? "VEIL COMPANION" : `VEIL COMPANION · ${stepIndex + 1} / ${totalStops}`, 82, 66);

  drawOrnamentalDivider(g, 48, 102, W - 96, urgent ? "rgba(224, 109, 97, 0.34)" : "rgba(201, 164, 92, 0.28)");

  g.fillStyle = P.warmIvory;
  g.font = `700 46px ${VEIL_FONT}`;
  g.fillText(stop.title, 48, 152);

  g.fillStyle = "#DDD2C2";
  g.font = `400 35px ${VEIL_FONT}`;
  let line = "";
  let baseline = 222;
  for (const word of stop.text.split(" ")) {
    const nextLine = line ? line + " " + word : word;
    if (line && g.measureText(nextLine).width > W - 96) {
      g.fillText(line, 48, baseline, W - 96);
      baseline += 50;
      line = word;
    } else line = nextLine;
  }
  g.fillText(line, 48, baseline, W - 96);

  const next = { id: "tour-next", label: stepIndex < 0 ? "สอนใช้งาน" : stepIndex + 1 === totalStops ? "จบบทเรียน" : "ถัดไป", x: 416, w: 448, accent: true };
  const btns: Array<{ id: string; label: string; x: number; w: number; accent?: boolean }> = urgent ? [] : stepIndex < 0 ? [next] : [
    { id: "tour-prev", label: "ย้อนกลับ", x: 48, w: 340 }, next,
    { id: "tour-exit", label: "ปิดบทเรียน", x: 892, w: 340 },
  ];
  const by = H - 102, bh = 66;
  for (const b of btns) {
    const hovered = hoveredId === b.id;
    roundRect(g, b.x, by, b.w, bh, 10);
    if (hovered) {
      g.fillStyle = "rgba(165, 30, 50, 0.62)";
    } else if (b.accent) {
      g.fillStyle = "rgba(88, 15, 32, 0.72)";
    } else {
      g.fillStyle = "rgba(41, 16, 22, 0.62)";
    }
    g.fill();
    g.strokeStyle = hovered ? P.champagne : b.accent ? P.imperialGold : P.antiqueGold;
    g.lineWidth = hovered ? 3 : 2;
    g.stroke();
    g.textAlign = "center";
    g.fillStyle = P.warmIvory;
    g.font = `600 24px ${VEIL_FONT}`;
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
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "rgba(41, 16, 22, 0.92)");
  grad.addColorStop(1, "rgba(16, 13, 14, 0.94)");
  roundRect(g, 4, 4, W - 8, H - 8, 18);
  g.fillStyle = grad;
  g.fill();
  g.strokeStyle = snap.estopLatched ? P.statusErr : "rgba(201, 164, 92, 0.68)";
  g.lineWidth = 2.5;
  g.stroke();

  pill(g, 24, 24, 236, 44, snap.mode === "VEIL"
    ? (snap.headLinked ? "VEIL · HEAD FOLLOW" : "VEIL · PERCEPTION") : "DRIVE · MANUAL",
  snap.mode === "VEIL" && !snap.driveArmed ? "gold" : "dim");
  pill(
    g,
    272,
    24,
    228,
    44,
    snap.estopLatched ? "E-STOP LATCHED" : diag.gripHeld ? "GRIP ARMED" : "GRIP SAFE",
    snap.estopLatched ? "err" : diag.gripHeld ? "ok" : "dim",
  );
  pill(g, 512, 24, 165, 44, `GEAR ${snap.speedMode}`, "gold");
  const batt = snap.batteryV !== null && snap.batteryV > 0.1 ? `${snap.batteryV.toFixed(2)}V` : "BATT N/A";
  pill(g, 690, 24, 310, 44, `${batt} · ${snap.fps || "--"} FPS`, snap.connected ? "ok" : "err");

  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = P.warmIvory;
  g.font = `500 21px ${VEIL_FONT}`;
  g.fillText(
    snap.mode === "VEIL"
      ? "หันหัว = หุ่นหันตาม · Grip + สติกซ้ายขับ · สติกขวาหมุน · X สลับโหมด · Y E-STOP"
      : "Grip + สติกซ้ายขับ/สไลด์ · สติกขวาหมุน · Trigger กดปุ่ม · X สลับโหมด · Y E-STOP",
    W / 2,
    122,
  );
}
