import { perceptionState, resolveEmbodimentReadout } from "../cockpit/embodimentStates";
import { companionAdvice } from "../cockpit/companionAdvice";
import { Store } from "../app/store";
import { CockpitController } from "../cockpit/safetyController";
import { CockpitView } from "../cockpit/cockpitView";
import { DEVICE_GUIDES, TOUR_DEVICES, TourController, detectTourDevice, type TourDevice } from "../cockpit/tourGuide";
import { detectCapabilities } from "../services/capabilities";
import { CommandLoop } from "../services/commandLoop";
import type { FoundRobot } from "../services/discovery";
import { HealthMonitor, healthUrlFor } from "../services/health";
import { DirectSource, RemoteSource, detectRemote } from "../services/streamAuth";
import { RobotLink } from "../services/transport";
import { VideoStream } from "../services/video";
import { shapeAxis } from "../services/locomotion";
import { LIMITS } from "../services/protocol";
import { h, setText } from "../ui/dom";

interface RoomEvents {
  back(): void;
  connecting(): void;
  failed(): void;
}

export function openDriveRoom(root: HTMLElement, robot: FoundRobot, events: RoomEvents): () => void {
  const state = new Store();
  const link = new RobotLink(state, robot.wsUrl, WebSocket, robot.protocols);
  const commands = new CommandLoop(state, link);
  const controller = new CockpitController(state, link, commands);
  const tour = new TourController();
  const health = new HealthMonitor(state, healthUrlFor(robot.wsUrl));
  const video = new VideoStream(state, async () =>
    robot.remoteVideo && await detectRemote() ? new RemoteSource() : new DirectSource(robot.whepUrl));

  const isCompactViewport = () => window.matchMedia("(max-width: 767px)").matches;
  const retryVideoFeed = () => {
    const v = state.state.video;
    if (v.blocked) void video.resumePlayback();
    else if (robot.source !== "mock") video.retry();
  };

  const stage = h("div", { class: "drive-stage", "aria-label": "ห้องควบคุมหุ่นยนต์สามมิติ VEIL" });
  const room = h("section", { class: "drive-room", "data-mode": "drive", "data-mobile-tab": "optics" });
  const backBtn = h("button", { type: "button", class: "back-btn", onclick: events.back }, "← หน้าหลัก");
  const connection = h("span", { class: "connection", role: "status" });
  const takeoverBtn = h("button", { type: "button", class: "mode-btn", hidden: true }, "ยึดสิทธิ์ควบคุม");
  const reconnectBtn = h("button", { type: "button", class: "mode-btn", hidden: true }, "เชื่อมต่อใหม่");
  const runtimeBadge = h("span", { class: "runtime-badge" }, "DESKTOP SIMULATION");
  const mirrorBanner = h("div", { class: "xr-mirror-banner", role: "status", hidden: true },
    "VR SESSION ACTIVE · READ-ONLY MONITORING MIRROR (E-STOP ENABLED)");
  const camera = h("button", { class: "camera-status", type: "button", disabled: true });
  const vrBtn = h("button", { class: "vr-enter-btn", type: "button", disabled: true }, "เข้าสู่ VR (PICO 4)");
  const vrHint = h("span", { class: "vr-hint" }, "กำลังตรวจสอบ WebXR…");
  const modeDriveBtn = h("button", { type: "button", class: "mode-btn" }, "DRIVE (1)");
  const modeVeilBtn = h("button", { type: "button", class: "mode-btn" }, "VEIL (2)");
  const modeHint = h("p", { class: "mode-hint" });
  const perceptionNotice = h("p", { class: "perception-status", role: "status", hidden: true });
  const embodimentChip = h("span", { class: "embodiment-chip", hidden: true });
  const sound = h("input", { type: "range", min: "0", max: "100", value: "0", "aria-label": "VEIL audio volume" });
  const soundBtn = h("button", { type: "button", "aria-pressed": "false" }, "Sound off");
  const audioControls = h("div", { class: "perception-audio", hidden: true }, soundBtn, sound);
  const speedBtn = h("button", { type: "button", class: "mode-btn" }, "GEAR 1");
  const lightBtn = h("button", { type: "button", class: "mode-btn" }, "ไฟ OFF (L)");
  const camTiltUpBtn = h("button", { type: "button", class: "mode-btn" }, "TILT ↑");
  const camTiltDownBtn = h("button", { type: "button", class: "mode-btn" }, "TILT ↓");
  const camResetBtn = h("button", { type: "button", class: "mode-btn" }, "ตั้งกล้องตรง (C)");
  const manualTilt = h("div", { class: "manual-tilt", role: "group", "aria-label": "ปรับมุมกล้อง" },
    camTiltUpBtn, camTiltDownBtn, camResetBtn);
  const camZoomOutBtn = h("button", { type: "button", class: "mode-btn" }, "ZOOM −");
  const camZoomInBtn = h("button", { type: "button", class: "mode-btn" }, "ZOOM +");
  const recenterBtn = h("button", { type: "button", class: "mode-btn" }, "จัดมุมมองใหม่ (R)");
  const tourBtn = h("button", { type: "button", class: "mode-btn" }, "สอนใช้งาน (T)");
  const guideSpeech = h("p", { class: "guide-transcript", role: "status" });
  const prevLesson = h("button", { type: "button", onclick: () => tour.prevStep() }, "ย้อนกลับ");
  const nextLesson = h("button", { type: "button", onclick: () => tour.nextStep() }, "ถัดไป");
  const controlsGuideBtn = h("button", { type: "button", class: "mode-btn" }, "ผังปุ่ม VR (H)");
  const veilDriveToggleBtn = h("button", { type: "button", class: "mode-btn veil-drive-toggle", "aria-expanded": "false" }, "บังคับล้อ");
  const mobileTabOpticsBtn = h("button", { type: "button", class: "mode-btn is-active", "aria-pressed": "true" }, "กล้อง & เสียง");
  const mobileTabDriveBtn = h("button", { type: "button", class: "mode-btn", "aria-pressed": "false" }, "ขับเคลื่อน");
  const mobileTabHealthBtn = h("button", { type: "button", class: "mode-btn", "aria-pressed": "false" }, "สุขภาพระบบ");
  const mobileCompanionTabs = h("div", { class: "mobile-companion-tabs", role: "tablist", "aria-label": "เครื่องมือ Mobile Companion" },
    mobileTabOpticsBtn, mobileTabDriveBtn, mobileTabHealthBtn);
  const mobileHealthCard = h("div", { class: "mobile-health-card" });
  const normalStopBtn = h("button", { type: "button", class: "mode-btn" }, "STOP (X)");
  const estopBtn = h("button", { type: "button", class: "stop" }, "E-STOP");
  const resetEstopBtn = h("button", { type: "button", class: "reset-estop", hidden: true }, "ปลดล็อก E-STOP");
  const debugToggleBtn = h("button", { type: "button", class: "debug-btn" }, "Debug");
  const debugBody = h("pre", { class: "debug-body" });
  const debugCloseBtn = h("button", { type: "button", class: "debug-close", "aria-label": "ปิดหน้าต่างสถานะ" }, "ปิด ✕");
  const debugDrawer = h("aside", { class: "debug-drawer", hidden: true, "aria-label": "System Diagnostics" },
    h("div", { class: "debug-head" }, h("span", {}, "VEIL DIAGNOSTICS"), debugCloseBtn),
    debugBody);
  const controls = h("div", { class: "drive-controls", "aria-label": "บังคับหุ่นยนต์" });
  const lookHint = h("p", { class: "look-hint" });

  // ── How-to dialog: one tab per input device, built from DEVICE_GUIDES ──
  const HELP_SEEN_KEY = "veil.helpSeen";
  const helpSeen = () => { try { return localStorage.getItem(HELP_SEEN_KEY) === "1"; } catch { return true; } };
  const helpBtn = h("button", { type: "button", class: "debug-btn help-btn", "aria-haspopup": "dialog", "aria-label": "วิธีใช้งาน", title: "วิธีใช้งานแยกตามอุปกรณ์ (กด ?)" }, "วิธีใช้งาน (?)");
  const helpCloseBtn = h("button", { type: "button", class: "debug-close", "aria-label": "ปิดวิธีใช้งาน" }, "ปิด ✕");
  const helpTabs = h("div", { class: "help-tabs", role: "tablist", "aria-label": "เลือกอุปกรณ์" });
  const helpBody = h("div", { class: "help-body", role: "tabpanel" });
  const helpDialog = h("div", { class: "help-dialog", role: "dialog", "aria-modal": "true", "aria-labelledby": "veil-help-title", lang: "th", hidden: true },
    h("div", { class: "help-panel" },
      h("div", { class: "debug-head help-head" }, h("h2", { id: "veil-help-title" }, "วิธีใช้งาน VEIL"), helpCloseBtn),
      helpTabs, helpBody));
  let helpOpen = false;
  let helpTab: TourDevice = "desktop";
  /** Device the operator picked by hand; null = follow browser detection. */
  let manualDevice: TourDevice | null = null;
  const coarsePointer = () => window.matchMedia("(pointer: coarse)").matches;
  const gamepadConnected = () => {
    try { return Array.from(navigator.getGamepads?.() ?? []).some((pad) => pad?.connected); } catch { return false; }
  };
  const activeDevice = (xrPresenting: boolean): TourDevice => xrPresenting
    ? "xr"
    : manualDevice ?? detectTourDevice({ coarsePointer: coarsePointer(), gamepadConnected: gamepadConnected() });

  function renderHelp(): void {
    const guide = DEVICE_GUIDES[helpTab];
    const detected = activeDevice(controller.xrPresenting);
    helpTabs.replaceChildren(...TOUR_DEVICES.map((device) => {
      const selected = device === helpTab;
      const tab = h("button", {
        type: "button", role: "tab", class: "help-tab", "aria-selected": selected ? "true" : "false",
        tabindex: selected ? 0 : -1,
      }, DEVICE_GUIDES[device].label, device === detected ? h("span", { class: "help-tab-badge" }, "กำลังใช้") : null);
      tab.addEventListener("click", () => { helpTab = device; renderHelp(); });
      tab.addEventListener("keydown", (event) => {
        if (event.code !== "ArrowRight" && event.code !== "ArrowLeft") return;
        event.preventDefault();
        event.stopPropagation();
        const step = event.code === "ArrowRight" ? 1 : -1;
        helpTab = TOUR_DEVICES[(TOUR_DEVICES.indexOf(helpTab) + step + TOUR_DEVICES.length) % TOUR_DEVICES.length];
        renderHelp();
        (helpTabs.querySelector('[aria-selected="true"]') as HTMLElement | null)?.focus();
      });
      return tab;
    }));
    const startBtn = h("button", { type: "button", class: "mode-btn help-start" }, `เริ่มทัวร์สำหรับ${guide.label}`);
    startBtn.addEventListener("click", () => {
      manualDevice = helpTab;
      closeHelp();
      tour.startTour(helpTab);
    });
    const autoBtn = h("button", { type: "button", class: "mode-btn help-auto" }, "ตรวจจับอุปกรณ์อัตโนมัติ");
    autoBtn.hidden = manualDevice === null;
    autoBtn.addEventListener("click", () => { manualDevice = null; renderHelp(); render(); });
    helpBody.replaceChildren(
      h("p", { class: "help-intro" }, guide.intro),
      h("h3", {}, "เริ่มต้น"),
      h("ol", { class: "help-steps" }, ...guide.setup.map((step) => h("li", {}, step))),
      h("h3", {}, "ปุ่มควบคุม"),
      h("table", { class: "help-controls" },
        h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "ทำอะไร"), h("th", { scope: "col" }, "กดอย่างไร"))),
        h("tbody", {}, ...guide.controls.map(([action, input]) => h("tr", {}, h("td", {}, action), h("td", {}, input))))),
      h("h3", {}, "เคล็ดลับและความปลอดภัย"),
      h("ul", { class: "help-tips" }, ...guide.tips.map((tip) => h("li", {}, tip))),
      h("div", { class: "help-actions" }, startBtn, autoBtn));
  }
  function openHelp(): void {
    if (controller.xrPresenting) return;
    helpOpen = true;
    helpTab = activeDevice(false);
    try { localStorage.setItem(HELP_SEEN_KEY, "1"); } catch { /* private mode */ }
    renderHelp();
    helpDialog.hidden = false;
    helpBtn.classList.remove("is-new");
    helpBtn.setAttribute("aria-expanded", "true");
    helpCloseBtn.focus();
  }
  function closeHelp(): void {
    if (!helpOpen) return;
    helpOpen = false;
    helpDialog.hidden = true;
    helpBtn.setAttribute("aria-expanded", "false");
    helpBtn.focus();
  }
  helpBtn.addEventListener("click", () => (helpOpen ? closeHelp() : openHelp()));
  helpCloseBtn.addEventListener("click", closeHelp);
  helpDialog.addEventListener("click", (event) => { if (event.target === helpDialog) closeHelp(); });
  if (!helpSeen()) helpBtn.classList.add("is-new");
  const onGamepadChange = () => render();
  const veilNotice = h("p", { class: "look-hint", role: "status", hidden: true });

  let view: CockpitView | null = null;
  let active = false;
  let stopped = false;
  let heldKey: string | null = null;
  let attached: MediaProvider | null = null;
  let debugOpen = false;
  let debugTimer = 0;
  let veilPadExpanded = false;
  let gamepadFrame = 0;
  let lastGamepad = "";

  const directions = {
    KeyW: { label: "เดินหน้า", icon: "↑", linear: 0.65, angular: 0 },
    KeyA: { label: "เลี้ยวซ้าย", icon: "←", linear: 0, angular: -0.65 },
    KeyS: { label: "ถอยหลัง", icon: "↓", linear: -0.65, angular: 0 },
    KeyD: { label: "เลี้ยวขวา", icon: "→", linear: 0, angular: 0.65 },
  } as const;
  type Direction = keyof typeof directions;

  function stopMotion(): void {
    heldKey = null;
    controls.querySelectorAll(".held").forEach((b) => b.classList.remove("held"));
    controller.releaseDrive();
  }

  function drive(key: Direction): void {
    if (controller.xrPresenting || !controller.connected || controller.estopLatched || document.hidden || heldKey === key) return;
    stopMotion();
    heldKey = key;
    const { linear, angular } = directions[key];
    controls.querySelector(`[data-drive="${key}"]`)?.classList.add("held");
    controller.setDriveInput(linear, angular, true);
  }

  for (const [key, direction] of Object.entries(directions)) {
    const button = h("button", { type: "button", "data-drive": key, "aria-label": direction.label, title: direction.label }, direction.icon);
    button.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      drive(key as Direction);
    });
    const release = () => { if (heldKey === key) stopMotion(); };
    button.addEventListener("lostpointercapture", release);
    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("keydown", (event) => {
      if (event.key !== " " && event.key !== "Enter") return;
      event.preventDefault();
      if (!event.repeat) drive(key as Direction);
    });
    button.addEventListener("keyup", (event) => {
      if (event.key === " " || event.key === "Enter") release();
    });
    button.addEventListener("blur", release);
    controls.append(button);
  }

  let restoreVolume = 35;
  function setVolume(value: number): void {
    sound.value = String(value);
    if (value > 0) restoreVolume = value;
    soundBtn.textContent = value ? "Sound on" : "Sound off";
    soundBtn.setAttribute("aria-pressed", String(value > 0));
    view?.setPerceptionVolume(value / 100);
  }
  sound.addEventListener("input", () => setVolume(sound.valueAsNumber));
  soundBtn.addEventListener("click", () => setVolume(sound.valueAsNumber ? 0 : restoreVolume));

  const setMobileTab = (tab: "optics" | "drive" | "health") => {
    room.dataset.mobileTab = tab;
    mobileTabOpticsBtn.classList.toggle("is-active", tab === "optics");
    mobileTabDriveBtn.classList.toggle("is-active", tab === "drive");
    mobileTabHealthBtn.classList.toggle("is-active", tab === "health");
    mobileTabOpticsBtn.setAttribute("aria-pressed", String(tab === "optics"));
    mobileTabDriveBtn.setAttribute("aria-pressed", String(tab === "drive"));
    mobileTabHealthBtn.setAttribute("aria-pressed", String(tab === "health"));
    mobileHealthCard.hidden = !isCompactViewport() || tab !== "health";
    if (!mobileHealthCard.hidden) render();
  };
  mobileTabOpticsBtn.addEventListener("click", () => setMobileTab("optics"));
  mobileTabDriveBtn.addEventListener("click", () => setMobileTab("drive"));
  mobileTabHealthBtn.addEventListener("click", () => setMobileTab("health"));

  veilDriveToggleBtn.addEventListener("click", () => {
    veilPadExpanded = !veilPadExpanded;
    room.dataset.veilPad = veilPadExpanded ? "open" : "closed";
    veilDriveToggleBtn.classList.toggle("is-active", veilPadExpanded);
    veilDriveToggleBtn.setAttribute("aria-expanded", String(veilPadExpanded));
  });

  takeoverBtn.addEventListener("click", () => link.takeOver());
  reconnectBtn.addEventListener("click", () => link.retry());
  modeDriveBtn.addEventListener("click", () => { if (!controller.xrPresenting) controller.setMode("DRIVE"); });
  modeVeilBtn.addEventListener("click", () => { if (!controller.xrPresenting) controller.setMode("VEIL"); });
  speedBtn.addEventListener("click", () => { if (!controller.xrPresenting) controller.toggleSpeedMode(); });
  lightBtn.addEventListener("click", () => { if (!controller.xrPresenting) controller.toggleLight(); });
  camTiltUpBtn.addEventListener("click", () => { if (!controller.xrPresenting) controller.nudgeCamera(-6); });
  camTiltDownBtn.addEventListener("click", () => { if (!controller.xrPresenting) controller.nudgeCamera(6); });
  camResetBtn.addEventListener("click", () => { if (!controller.xrPresenting) controller.resetCamera(); });
  camZoomOutBtn.addEventListener("click", () => { if (!controller.xrPresenting) controller.adjustDisplayZoom(-0.25); });
  camZoomInBtn.addEventListener("click", () => { if (!controller.xrPresenting) controller.adjustDisplayZoom(0.25); });
  recenterBtn.addEventListener("click", () => { if (!controller.xrPresenting) view?.recenter(); });
  tourBtn.addEventListener("click", () => { if (!controller.xrPresenting) tour.toggleTour(); });
  controlsGuideBtn.addEventListener("click", () => { if (!controller.xrPresenting) tour.toggleControlsGuide(); });
  normalStopBtn.addEventListener("click", () => { if (!controller.xrPresenting) { stopMotion(); controller.normalStop(); } });
  estopBtn.addEventListener("click", () => { stopMotion(); controller.emergencyStop(); });
  resetEstopBtn.addEventListener("click", () => { if (!controller.xrPresenting) controller.resetEmergencyStop(); });
  vrBtn.addEventListener("click", () => {
    if (!view) return;
    if (view.presenting) view.exitXR();
    else void view.enterXR().catch((e) => { vrHint.textContent = e instanceof Error ? e.message : String(e); });
  });
  const toggleDebug = (open?: boolean) => {
    debugOpen = open ?? !debugOpen;
    debugDrawer.hidden = !debugOpen;
    debugToggleBtn.classList.toggle("is-active", debugOpen);
    renderDebug();
  };
  debugToggleBtn.addEventListener("click", () => toggleDebug());
  debugCloseBtn.addEventListener("click", () => toggleDebug(false));

  const onDown = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    if (event.code === "Escape" || event.code === "Space") {
      event.preventDefault();
      stopMotion();
      controller.emergencyStop();
      closeHelp();
      return;
    }
    if (controller.xrPresenting) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "?" || event.code === "F1") {
      event.preventDefault();
      if (!event.repeat) (helpOpen ? closeHelp() : openHelp());
      return;
    }
    // While reading the guide, only the safety keys above stay live.
    if (helpOpen) return;
    if (event.code in directions) {
      event.preventDefault();
      if (!event.repeat) drive(event.code as Direction);
      return;
    }
    if (event.repeat) return;
    if (event.code === "Digit1") controller.setMode("DRIVE");
    else if (event.code === "Digit2") controller.setMode("VEIL");
    else if (event.code === "KeyM") controller.toggleMode();
    else if (event.code === "KeyR") view?.recenter();
    else if (event.code === "KeyL") controller.toggleLight();
    else if (event.code === "KeyG") controller.toggleSpeedMode();
    else if (event.code === "KeyC") controller.resetCamera();
    else if (event.code === "KeyX") { stopMotion(); controller.normalStop(); }
    else if (event.code === "Equal" || event.code === "NumpadAdd") controller.adjustDisplayZoom(0.25);
    else if (event.code === "Minus" || event.code === "NumpadSubtract") controller.adjustDisplayZoom(-0.25);
    else if (event.code === "KeyT") tour.toggleTour();
    else if (event.code === "KeyH") tour.toggleControlsGuide();
    else if (event.code === "ArrowUp") { event.preventDefault(); controller.nudgeCamera(-6); }
    else if (event.code === "ArrowDown") { event.preventDefault(); controller.nudgeCamera(6); }
  };
  const onUp = (event: KeyboardEvent) => { if (event.code === heldKey) stopMotion(); };
  const onVisibility = () => {
    if (document.hidden) {
      stopMotion();
      if (controller.mode === "VEIL") {
        veilNotice.textContent = "พัก VEIL เพราะหน้าเว็บถูกซ่อน กด VEIL เพื่อเริ่มใหม่";
        veilNotice.hidden = false;
      }
      controller.onSafeStateTrigger();
    }
  };
  const onResize = () => render();

  // Desktop gamepad: DRIVE uses left stick for pan/tilt and right stick for
  // the chassis. VEIL uses the right stick for camera head only.
  const pollGamepad = () => {
    if (!active || stopped) return;
    const gp = Array.from(navigator.getGamepads?.() ?? []).find(Boolean);
    if (gp) {
      const axis = (i: number) => Number.isFinite(gp.axes[i]) ? gp.axes[i] : 0;
      const lx = shapeAxis(axis(0));
      const ly = shapeAxis(axis(1));
      const rx = shapeAxis(axis(2));
      const ry = shapeAxis(axis(3));
      const signature = `${controller.mode}|${lx.toFixed(2)}|${ly.toFixed(2)}|${rx.toFixed(2)}|${ry.toFixed(2)}`;
      if (signature !== lastGamepad) {
        lastGamepad = signature;
        if (controller.mode === "DRIVE") {
          controller.setCameraPanTilt(lx * LIMITS.yaw.max, ly * LIMITS.pitch.max);
          controller.setDriveInput(-ry, rx, true);
        } else {
          controller.setVeilCameraTarget(rx * LIMITS.yaw.max, ry * LIMITS.pitch.max);
        }
      }
      if (controller.mode === "DRIVE" && Math.abs(rx) < 0.005 && Math.abs(ry) < 0.005) controller.releaseDrive();
    }
    gamepadFrame = window.requestAnimationFrame(pollGamepad);
  };

  const cameraCopy = {
    idle: "กำลังเปิดกล้อง…", connecting: "กำลังเปิดกล้อง…", reconnecting: "กำลังเชื่อมต่อกล้องใหม่…",
    live: "กล้องสด", offline: "ยังไม่มีภาพจากกล้อง", unauthorized: "กล้องต้องได้รับสิทธิ์",
    unavailable: "เบราว์เซอร์นี้เปิดกล้องไม่ได้", error: "เชื่อมต่อกล้องไม่ได้",
  } as const;
  camera.addEventListener("click", () => {
    if (!controller.xrPresenting) retryVideoFeed();
  });

  function renderDebug(): void {
    if (!debugOpen || stopped) return;
    const s = controller.snapshot();
    const hState = state.state.health;
    const xrDiag = view?.controllerDiag;
    const v = state.state.video;
    const decoded = !!(v.state === "live" && !v.blocked && video.element.readyState >= 2 && video.element.videoWidth);
    const readout = resolveEmbodimentReadout(s, state.state, decoded);
    const lines = [
      `Runtime       : ${s.runtimeLabel}${s.xrPresenting ? " (VR PRIMARY · MIRROR)" : ""}`,
      `WebXR Support : ${s.xrSupported ? "immersive-vr READY" : s.xrUnavailableReason ?? "Unsupported"}`,
      `XR Session    : ${s.xrSessionState} · track=${s.xrTrackingState} · vis=${s.xrVisibilityState}${s.xrError ? ` · err=${s.xrError}` : ""}`,
      `Mode          : ${s.mode} (headLink=${state.state.control.headLink})`,
      `Perception    : ${readout.perceptionPhase} · ${readout.embodimentPhase}`,
      `Robot Link    : ${state.state.link.state.toUpperCase()} (${s.robotSource})`,
      `Optics        : ${readout.subsystems.optics.label} (${decoded ? `${video.element.videoWidth}x${video.element.videoHeight}` : "no decoded frames"})`,
      `Pan/Tilt Cap  : ${s.panTiltLabel}`,
      `Head Pose     : yaw ${s.headPose.yaw.toFixed(1)}° / pitch ${s.headPose.pitch.toFixed(1)}°`,
      `Drive         : lin ${state.state.control.drive.linear.toFixed(2)} / ang ${state.state.control.drive.angular.toFixed(2)} · Gear ${s.speedMode}`,
      `Safety        : E-STOP=${s.estopLatched ? "LATCHED" : "READY"} · Armed=${s.driveArmed}`,
      `Telemetry     : batt=${readout.subsystems.battery.label} · ack=${s.ackSeq ?? "--"} · tx=${s.sentSeq}`,
      `Sensors       : ${readout.subsystems.jointsAndDepth.label}`,
      `Health (/health): ${hState.state}${hState.tempC !== null ? ` · ${hState.tempC.toFixed(1)}°C` : ""}${hState.hardware ? ` · pt=${hState.hardware.pantilt} drv=${hState.hardware.drive}` : ""}`,
      `XR Input      : hands=[${xrDiag?.connectedHands.join(",") || "none"}] grip=${xrDiag?.gripHeld ?? false}`,
      `XR Direct     : hover=${xrDiag?.directHoveredId ?? "none"} · press=${xrDiag?.directPressedId ?? "none"} · last=${xrDiag?.lastMethod ?? "none"}`,
      `Render Profile: ${view?.qualityProfile ?? "desktop-presentation"} · FPS=${s.fps || "--"}`,
    ];
    debugBody.textContent = lines.join("\n");
  }

  function render(): void {
    if (stopped || !active) return;
    const snap = controller.snapshot();
    const connected = snap.connected;
    const device = activeDevice(snap.xrPresenting);
    tour.setDevice(device);
    lookHint.textContent = lookHintFor(device, snap.mode);
    const veil = snap.mode === "VEIL";
    const compact = isCompactViewport();
    const vrMirror = snap.xrPresenting;

    room.dataset.mode = veil ? "veil" : "drive";
    room.dataset.xrMirror = vrMirror ? "true" : "false";
    room.dataset.veilPad = veil && veilPadExpanded ? "open" : "closed";
    if (veil) veilNotice.hidden = true;

    const refusal = state.state.link.refusal;
    connection.textContent = connected
      ? (robot.source === "mock" ? "เชื่อมต่อแล้ว · จำลอง" : "เชื่อมต่อแล้ว")
      : refusal === "busy" ? "หุ่นยนต์กำลังถูกใช้งาน" : "กำลังเชื่อมต่อใหม่…";
    connection.classList.toggle("online", connected);
    takeoverBtn.hidden = connected || (refusal !== "busy" && refusal !== "taken");
    reconnectBtn.hidden = connected || refusal === "busy" || refusal === "taken";

    const deviceTag = compact ? "MOBILE" : "PC";
    runtimeBadge.textContent = snap.xrPresenting ? snap.runtimeLabel
      : snap.robotSource === "hardware" ? `${deviceTag} · หุ่นจริง` : `${deviceTag} · จำลอง`;
    runtimeBadge.hidden = !snap.xrPresenting && snap.robotSource === "unverified";
    runtimeBadge.classList.toggle("is-vr", snap.xrPresenting);
    mirrorBanner.hidden = !vrMirror;

    modeDriveBtn.classList.toggle("is-active", !veil);
    modeVeilBtn.classList.toggle("is-active", veil);
    modeDriveBtn.setAttribute("aria-pressed", String(!veil));
    modeVeilBtn.setAttribute("aria-pressed", String(veil));
    modeDriveBtn.disabled = vrMirror;
    modeVeilBtn.disabled = !connected || snap.estopLatched || vrMirror;
    modeHint.textContent = vrMirror ? "VR PRIMARY · หน้าจอนี้ดูสถานะเท่านั้น"
      : veil ? "มุมมองจากตัวหุ่น · การหันมุมมองไม่ขยับหุ่น"
      : "ขับด้วยมือ · ปรับมุมกล้องแยก";

    const v = state.state.video;
    const decoded = !!(v.state === "live" && !v.blocked && video.element.readyState >= 2 && video.element.videoWidth);
    const readout = resolveEmbodimentReadout(snap, state.state, decoded);
    const perception = perceptionState(snap, v);
    perceptionNotice.hidden = !veil;
    if (perceptionNotice.textContent !== perception) perceptionNotice.textContent = perception;

    embodimentChip.hidden = !veil;
    embodimentChip.textContent = readout.hardwareKind === "hardware"
      ? `HARDWARE · ${readout.subsystems.battery.label}`
      : readout.hardwareKind === "simulated"
        ? `SIMULATED · ${readout.subsystems.battery.label}`
        : "UNVERIFIED";
    embodimentChip.dataset.tone = readout.hardwareKind;

    audioControls.hidden = !veil && !vrMirror;

    speedBtn.textContent = `GEAR ${snap.speedMode} (${snap.speedMode === 2 ? "100%" : "50%"})`;
    speedBtn.disabled = vrMirror;
    lightBtn.textContent = `ไฟ ${snap.lightOn ? "ON" : "OFF"} (L)`;
    lightBtn.classList.toggle("is-active", snap.lightOn);

    const hardware = state.state.health.hardware;
    manualTilt.hidden = veil;
    const canTilt = connected && !vrMirror && !veil && !snap.estopLatched && hardware?.pantilt !== false;
    camTiltUpBtn.disabled = camTiltDownBtn.disabled = !canTilt;
    camResetBtn.disabled = !canTilt;
    lightBtn.disabled = vrMirror || !connected || hardware?.light === false;
    controls.querySelectorAll<HTMLButtonElement>("button").forEach((button) => {
      button.disabled = vrMirror || !connected || snap.estopLatched || hardware?.drive === false;
    });

    camZoomOutBtn.disabled = vrMirror;
    camZoomInBtn.disabled = vrMirror;
    camZoomInBtn.textContent = `ZOOM + (${snap.displayZoom.toFixed(1)}x)`;
    recenterBtn.disabled = vrMirror;
    tourBtn.disabled = vrMirror;
    helpBtn.disabled = vrMirror;
    setText(helpBtn, compact ? "?" : "วิธีใช้งาน (?)");
    if (vrMirror) closeHelp();
    controlsGuideBtn.disabled = vrMirror;
    veilDriveToggleBtn.hidden = !veil || compact;
    veilDriveToggleBtn.disabled = vrMirror;
    mobileCompanionTabs.hidden = !compact || vrMirror;
    mobileHealthCard.hidden = !compact || room.dataset.mobileTab !== "health";
    normalStopBtn.disabled = vrMirror || !connected || snap.estopLatched;
    tourBtn.classList.toggle("is-active", tour.tourActive);
    tour.setMode(snap.mode);
    const advice = companionAdvice(snap, state.state, decoded);
    const urgent = advice.mood === "alert" || !connected || snap.xrTrackingState === "lost";
    const lesson = urgent ? null : tour.currentStop;
    const title = lesson ? `${tour.stepIndex + 1}/${tour.totalSteps} · ${lesson.title}` : advice.title;
    setText(guideSpeech, `${title} — ${lesson?.text ?? advice.text}`);
    setText(tourBtn, tour.tourActive ? "ปิดบทเรียน" : `สอนใช้งาน · ${tour.deviceLabel}${device === "desktop" ? " (T)" : ""}`);
    tourBtn.hidden = urgent && !tour.tourActive;
    nextLesson.hidden = prevLesson.hidden = !lesson;
    prevLesson.disabled = tour.stepIndex === 0;
    setText(nextLesson, tour.stepIndex + 1 === tour.totalSteps ? "จบบทเรียน" : "ถัดไป");
    controlsGuideBtn.classList.toggle("is-active", tour.showControlsGuide);
    estopBtn.classList.toggle("is-latched", snap.estopLatched);
    resetEstopBtn.hidden = !snap.estopLatched;
    resetEstopBtn.disabled = vrMirror;

    vrBtn.hidden = compact && !snap.xrSupported && !snap.xrPresenting;
    vrBtn.disabled = !snap.xrSupported && !snap.xrPresenting;
    vrBtn.textContent = snap.xrPresenting ? "ออกจาก VR" : "เข้าสู่ VR (PICO 4)";
    vrHint.textContent = snap.xrPresenting
      ? "VR Session Active"
      : (snap.xrSupported ? "พร้อมเข้าสู่ PICO 4 VR" : (snap.xrUnavailableReason ?? "Desktop Simulator"));

    const canRetryVideo = (v.state === "error" || v.state === "offline") && robot.source !== "mock";
    camera.textContent = v.blocked
      ? "แตะเพื่อเปิดภาพกล้อง"
      : (canRetryVideo ? `${cameraCopy[v.state]} · ลองใหม่` : cameraCopy[v.state]);
    camera.disabled = vrMirror || (!v.blocked && !canRetryVideo);

    const stream = v.state === "live" || v.state === "reconnecting" ? video.element.srcObject : null;
    if (stream !== attached) {
      attached = stream;
      view?.attachVideo(stream ? video.element : null);
      if (!view) video.element.hidden = !stream;
    }

    if (!mobileHealthCard.hidden) {
      // Companion Health Card (mobile companion tab & truthful availability)
      const healthSnap = state.state.health;
      const healthRows = [
        ["การเชื่อมต่อ", connected ? `${robot.name} · ${snap.robotSource === "mock" ? "จำลอง" : "หุ่นจริง"}` : "หลุดการเชื่อมต่อ"],
        ["สิทธิ์ควบคุม", vrMirror ? "VR PICO 4 (Mobile ดูสถานะ)" : connected ? "Operator หลัก" : "รอเชื่อมต่อ"],
        ["กล้อง", `${readout.subsystems.optics.label}`],
        ["แบตเตอรี่", `${readout.subsystems.battery.label}`],
        ["การขับเคลื่อน / Tilt", `${readout.subsystems.driveChassis.label} · ${readout.subsystems.tiltServo.label}`],
        ["Pi /health", healthSnap.state === "ok"
          ? `${healthSnap.tempC !== null ? `${healthSnap.tempC.toFixed(1)}°C` : "OK"} · cam ${healthSnap.camera}`
          : healthSnap.state === "unsupported" ? "ไม่รองรับ (Mock/Bridge)" : healthSnap.state.toUpperCase()],
      ];
      mobileHealthCard.replaceChildren(
        ...healthRows.map(([k, val]) => h("div", { class: "health-kv" }, h("span", {}, k), h("strong", {}, val))),
      );
    }

    if (debugOpen) renderDebug();
  }

  function mount(): void {
    active = true;
    room.replaceChildren(
      stage,
      h("header", { class: "drive-header" },
        h("div", { class: "header-left" },
          backBtn,
          h("div", { class: "header-title" }, h("h1", {}, "ห้องขับ 360°"), h("span", { class: "robot-name" }, robot.name)),
          runtimeBadge),
        h("div", { class: "mode-picker" },
          h("div", { class: "mode-switch", role: "group", "aria-label": "โหมดควบคุม" }, modeDriveBtn, modeVeilBtn),
          h("div", { class: "mode-meta" }, modeHint, perceptionNotice, embodimentChip)),
        h("div", { class: "header-right" }, takeoverBtn, reconnectBtn, connection, vrBtn, helpBtn, debugToggleBtn)),
      guideSpeech, mirrorBanner,
      debugDrawer, helpDialog,
      h("div", { class: "drive-footer" },
        mobileCompanionTabs,
        mobileHealthCard,
        h("div", { class: "view-controls" },
          h("div", { class: "sim-bar" },
            camera, lightBtn, camZoomOutBtn, camZoomInBtn, recenterBtn,
          ),
          manualTilt,
          audioControls,
          h("div", { class: "status-bar" }, veilDriveToggleBtn, tourBtn, prevLesson, nextLesson, controlsGuideBtn, vrHint),
          lookHint, veilNotice),
        h("div", { class: "motion" },
          h("div", { class: "motion-head" }, h("span", {}, "ขับด้วยมือ"), speedBtn),
          controls,
          h("div", { class: "estop-wrap" }, normalStopBtn, estopBtn, resetEstopBtn),
          h("small", {}, "WASD ขับ · X หยุด · Space หยุดฉุกเฉิน"))));
    root.replaceChildren(room);

    try {
      view = new CockpitView(stage, controller, tour, robot.name, {
        onNotice: (msg) => { vrHint.textContent = msg; },
        onXRUnavailable: (msg) => { vrHint.textContent = msg; },
        onRetryVideo: retryVideoFeed,
      });
    } catch {
      guideSpeech.classList.add("guide-fallback");
      stage.replaceChildren(video.element, h("p", { class: "fallback-note" }, "เบราว์เซอร์นี้เปิดห้อง 3D ไม่ได้"));
      video.element.hidden = true;
      lookHint.hidden = true;
    }

    events.connecting();
    root.querySelector("h1")?.focus();
    commands.start();
    gamepadFrame = window.requestAnimationFrame(pollGamepad);
    health.start();
    if (robot.source !== "mock") void video.start();
    else state.patch("video", { state: "offline" });
    void detectCapabilities().then((caps) => {
      if (!stopped) controller.setCapabilities(caps);
    });
    debugTimer = window.setInterval(() => { if (debugOpen) renderDebug(); }, 500);
    render();
  }

  const timeout = window.setTimeout(() => { dispose(); events.failed(); }, 8000);
  const unsubscribeStore = state.subscribe((current, previous) => {
    if (active && previous.link.state === "connected" && current.link.state !== "connected") {
      if (controller.mode === "VEIL") {
        veilNotice.textContent = "พัก VEIL เพราะการเชื่อมต่อกับ Pi หลุด เมื่อเชื่อมใหม่แล้วให้กด VEIL อีกครั้ง";
        veilNotice.hidden = false;
      }
      stopMotion();
      controller.onSafeStateTrigger();
    }
    if (!active && current.link !== previous.link && controller.connected) {
      clearTimeout(timeout);
      mount();
    }
    if (current.link !== previous.link || current.video !== previous.video || current.health !== previous.health) {
      render();
    }
  });
  const unsubscribeCtrl = controller.subscribe(render);
  const unsubscribeTour = tour.subscribe(render);

  function dispose(): void {
    if (stopped) return;
    stopped = true;
    clearTimeout(timeout);
    clearInterval(debugTimer);
    cancelAnimationFrame(gamepadFrame);
    unsubscribeStore();
    unsubscribeCtrl();
    unsubscribeTour();
    stopMotion();
    controller.onSafeStateTrigger();
    health.stop();
    commands.stop();
    video.stop();
    link.stop();
    view?.dispose();
    window.removeEventListener("keydown", onDown);
    window.removeEventListener("keyup", onUp);
    window.removeEventListener("blur", stopMotion);
    window.removeEventListener("pagehide", dispose);
    window.removeEventListener("resize", onResize);
    window.removeEventListener("gamepadconnected", onGamepadChange);
    window.removeEventListener("gamepaddisconnected", onGamepadChange);
    document.removeEventListener("visibilitychange", onVisibility);
  }

  window.addEventListener("keydown", onDown);
  window.addEventListener("keyup", onUp);
  window.addEventListener("blur", stopMotion);
  window.addEventListener("pagehide", dispose);
  window.addEventListener("resize", onResize);
  window.addEventListener("gamepadconnected", onGamepadChange);
  window.addEventListener("gamepaddisconnected", onGamepadChange);
  document.addEventListener("visibilitychange", onVisibility);
  link.start();
  return dispose;
}

/** One-line reminder under the view, matching the input device actually in use. */
function lookHintFor(device: TourDevice, mode: "DRIVE" | "VEIL"): string {
  const drive = mode === "DRIVE";
  switch (device) {
    case "gamepad":
      return drive
        ? "จอยซ้าย: หันกล้อง PAN / TILT · จอยขวา: ขับรถ · ปล่อยจอยรถหยุด"
        : "VEIL · จอยขวา: หันหัวหุ่น ±80° · รถหยุดอยู่กับที่";
    case "touch":
      return drive
        ? "กดค้างปุ่มลูกศรเพื่อขับ · ปล่อยนิ้วรถหยุด · ปุ่มแดง = หยุดฉุกเฉิน"
        : "VEIL · ลากนิ้วบนภาพเพื่อหันหัวหุ่น ±80° · รถหยุดอยู่กับที่";
    case "xr":
      return drive
        ? "บีบ Grip ค้างเพื่อขับ · จอยซ้าย: เดิน · จอยขวา: หมุน · ปุ่ม Y = E-STOP"
        : "VEIL · หันศีรษะ = หัวหุ่นหันตาม ±80° · ปุ่ม Y = E-STOP";
    default:
      return drive
        ? "WASD ขับ · ↑/↓ เอียงกล้อง · R จัดมุมกลาง · Space หยุดฉุกเฉิน · ? วิธีใช้งาน"
        : "VEIL · ลากเมาส์บนภาพเพื่อหันหัวหุ่น ±80° · R หัวหุ่นกลับตรงหน้า · ? วิธีใช้งาน";
  }
}
