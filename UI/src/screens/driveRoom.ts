import { Store } from "../app/store";
import { CockpitController } from "../cockpit/safetyController";
import { CockpitView } from "../cockpit/cockpitView";
import { TourController } from "../cockpit/tourGuide";
import { detectCapabilities } from "../services/capabilities";
import { CommandLoop } from "../services/commandLoop";
import type { FoundRobot } from "../services/discovery";
import { HealthMonitor, healthUrlFor } from "../services/health";
import { DirectSource, RemoteSource, detectRemote } from "../services/streamAuth";
import { RobotLink } from "../services/transport";
import { VideoStream } from "../services/video";
import { h } from "../ui/dom";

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

  const stage = h("div", { class: "drive-stage", "aria-label": "ห้องควบคุมหุ่นยนต์สามมิติ VEIL" });
  const room = h("section", { class: "drive-room", "data-mode": "drive" });
  const connection = h("span", { class: "connection", role: "status" });
  const takeoverBtn = h("button", { type: "button", class: "mode-btn", hidden: true }, "ยึดสิทธิ์ควบคุม");
  const reconnectBtn = h("button", { type: "button", class: "mode-btn", hidden: true }, "เชื่อมต่อใหม่");
  const runtimeBadge = h("span", { class: "runtime-badge" }, "DESKTOP SIMULATION");
  const camera = h("button", { class: "camera-status", type: "button", disabled: true });
  const vrBtn = h("button", { class: "vr-enter-btn", type: "button", disabled: true }, "เข้าสู่ VR (PICO 4)");
  const vrHint = h("span", { class: "vr-hint" }, "กำลังตรวจสอบ WebXR…");
  const modeDriveBtn = h("button", { type: "button", class: "mode-btn" }, "DRIVE (1)");
  const modeVeilBtn = h("button", { type: "button", class: "mode-btn" }, "VEIL (2)");
  const modeHint = h("p", { class: "mode-hint" });
  const speedBtn = h("button", { type: "button", class: "mode-btn" }, "GEAR 1");
  const lightBtn = h("button", { type: "button", class: "mode-btn" }, "ไฟ OFF (L)");
  const camTiltUpBtn = h("button", { type: "button", class: "mode-btn" }, "TILT ↑");
  const camTiltDownBtn = h("button", { type: "button", class: "mode-btn" }, "TILT ↓");
  const camResetBtn = h("button", { type: "button", class: "mode-btn" }, "ตั้งกล้องตรง (C)");
  const manualTilt = h("div", { class: "manual-tilt", role: "group", "aria-label": "ปรับมุมกล้อง" },
    camTiltUpBtn, camTiltDownBtn, camResetBtn);
  const camZoomOutBtn = h("button", { type: "button", class: "mode-btn" }, "ZOOM −");
  const camZoomInBtn = h("button", { type: "button", class: "mode-btn" }, "ZOOM +");
  const tourBtn = h("button", { type: "button", class: "mode-btn" }, "พาทัวร์ (T)");
  const controlsGuideBtn = h("button", { type: "button", class: "mode-btn" }, "ผังปุ่ม VR (H)");
  const normalStopBtn = h("button", { type: "button", class: "mode-btn" }, "STOP (X)");
  const estopBtn = h("button", { type: "button", class: "stop" }, "E-STOP");
  const resetEstopBtn = h("button", { type: "button", class: "reset-estop", hidden: true }, "ปลดล็อก E-STOP");
  const debugToggleBtn = h("button", { type: "button", class: "debug-btn" }, "Debug");
  const debugDrawer = h("aside", { class: "debug-drawer", hidden: true, "aria-label": "Desktop Simulator Diagnostics" });
  const controls = h("div", { class: "drive-controls", "aria-label": "บังคับหุ่นยนต์" });
  const lookHint = h("p", { class: "look-hint" }, "ลาก: หันมอง 360° · คลิกปุ่มในห้อง 3D · WASD: ขับเคลื่อน");
  const veilNotice = h("p", { class: "look-hint", role: "status", hidden: true });

  let view: CockpitView | null = null;
  let active = false;
  let stopped = false;
  let heldKey: string | null = null;
  let attached: MediaProvider | null = null;
  let debugOpen = false;
  let debugTimer = 0;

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
    if (!controller.connected || controller.estopLatched || document.hidden || heldKey === key) return;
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

  takeoverBtn.addEventListener("click", () => link.takeOver());
  reconnectBtn.addEventListener("click", () => link.retry());
  modeDriveBtn.addEventListener("click", () => controller.setMode("DRIVE"));
  modeVeilBtn.addEventListener("click", () => controller.setMode("VEIL"));
  speedBtn.addEventListener("click", () => controller.toggleSpeedMode());
  lightBtn.addEventListener("click", () => controller.toggleLight());
  camTiltUpBtn.addEventListener("click", () => controller.nudgeCamera(-6));
  camTiltDownBtn.addEventListener("click", () => controller.nudgeCamera(6));
  camResetBtn.addEventListener("click", () => controller.resetCamera());
  camZoomOutBtn.addEventListener("click", () => controller.adjustDisplayZoom(-0.25));
  camZoomInBtn.addEventListener("click", () => controller.adjustDisplayZoom(0.25));
  tourBtn.addEventListener("click", () => tour.toggleTour());
  controlsGuideBtn.addEventListener("click", () => tour.toggleControlsGuide());
  normalStopBtn.addEventListener("click", () => { stopMotion(); controller.normalStop(); });
  estopBtn.addEventListener("click", () => { stopMotion(); controller.emergencyStop(); });
  resetEstopBtn.addEventListener("click", () => controller.resetEmergencyStop());
  vrBtn.addEventListener("click", () => {
    if (!view) return;
    if (view.presenting) view.exitXR();
    else void view.enterXR().catch((e) => { vrHint.textContent = e instanceof Error ? e.message : String(e); });
  });
  debugToggleBtn.addEventListener("click", () => {
    debugOpen = !debugOpen;
    debugDrawer.hidden = !debugOpen;
    debugToggleBtn.classList.toggle("is-active", debugOpen);
    renderDebug();
  });

  const onDown = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    if (event.code === "Escape" || event.code === "Space") {
      event.preventDefault();
      stopMotion();
      controller.emergencyStop();
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return;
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

  const cameraCopy = {
    idle: "กำลังเปิดกล้อง…", connecting: "กำลังเปิดกล้อง…", reconnecting: "กำลังเชื่อมต่อกล้องใหม่…",
    live: "กล้องสด", offline: "ยังไม่มีภาพจากกล้อง", unauthorized: "กล้องต้องได้รับสิทธิ์",
    unavailable: "เบราว์เซอร์นี้เปิดกล้องไม่ได้", error: "เชื่อมต่อกล้องไม่ได้",
  } as const;
  camera.addEventListener("click", () => {
    const v = state.state.video;
    if (v.blocked) void video.resumePlayback();
    else if ((v.state === "error" || v.state === "offline") && robot.source !== "mock") video.retry();
  });

  function renderDebug(): void {
    if (!debugOpen || stopped) return;
    const s = controller.snapshot();
    const hState = state.state.health;
    const xrDiag = view?.controllerDiag;
    const lines = [
      `Runtime       : ${s.runtimeLabel}`,
      `WebXR Support : ${s.xrSupported ? "immersive-vr READY" : s.xrUnavailableReason ?? "Unsupported"}`,
      `Mode          : ${s.mode} (headLink=${state.state.control.headLink})`,
      `Robot Link    : ${state.state.link.state.toUpperCase()} (${s.robotSource})`,
      `Pan/Tilt Cap  : ${s.panTiltLabel}`,
      `Head Pose     : yaw ${s.headPose.yaw.toFixed(1)}° / pitch ${s.headPose.pitch.toFixed(1)}°`,
      `Drive         : lin ${state.state.control.drive.linear.toFixed(2)} / ang ${state.state.control.drive.angular.toFixed(2)} · Gear ${s.speedMode}`,
      `Safety        : E-STOP=${s.estopLatched ? "LATCHED" : "READY"} · Armed=${s.driveArmed}`,
      `Telemetry     : batt=${s.batteryV !== null ? s.batteryV.toFixed(2) + "V" : "--"} · ack=${s.ackSeq ?? "--"} · tx=${s.sentSeq}`,
      `Health (/health): ${hState.state}${hState.tempC !== null ? ` · ${hState.tempC.toFixed(1)}°C` : ""}${hState.hardware ? ` · pt=${hState.hardware.pantilt} drv=${hState.hardware.drive}` : ""}`,
      `XR Input      : hands=[${xrDiag?.connectedHands.join(",") || "none"}] grip=${xrDiag?.gripHeld ?? false}`,
      `Renderer FPS  : ${s.fps || "--"}`,
    ];
    debugDrawer.textContent = lines.join("\n");
  }

  function render(): void {
    if (stopped || !active) return;
    const snap = controller.snapshot();
    const connected = snap.connected;
    const veil = snap.mode === "VEIL";
    room.dataset.mode = veil ? "veil" : "drive";
    if (veil) veilNotice.hidden = true;

    const refusal = state.state.link.refusal;
    connection.textContent = connected
      ? (robot.source === "mock" ? "เชื่อมต่อแล้ว · จำลอง" : "เชื่อมต่อแล้ว")
      : refusal === "busy" ? "หุ่นยนต์กำลังถูกใช้งาน" : "กำลังเชื่อมต่อใหม่…";
    connection.classList.toggle("online", connected);
    takeoverBtn.hidden = connected || (refusal !== "busy" && refusal !== "taken");
    reconnectBtn.hidden = connected || refusal === "busy" || refusal === "taken";

    runtimeBadge.textContent = snap.xrPresenting ? snap.runtimeLabel
      : snap.robotSource === "hardware" ? "PC · หุ่นจริง" : "PC · จำลอง";
    runtimeBadge.hidden = !snap.xrPresenting && snap.robotSource === "unverified";
    runtimeBadge.classList.toggle("is-vr", snap.xrPresenting);

    modeDriveBtn.classList.toggle("is-active", !veil);
    modeVeilBtn.classList.toggle("is-active", veil);
    modeDriveBtn.setAttribute("aria-pressed", String(!veil));
    modeVeilBtn.setAttribute("aria-pressed", String(veil));
    modeVeilBtn.disabled = !connected || snap.estopLatched;
    modeHint.textContent = veil
      ? (snap.driveArmed ? "ขับด้วยมือ · พักการตามหัว" : "ภาพกล้องติดมุมมอง · หุ่นตามการหัน")
      : "ขับด้วยมือ · ปรับมุมกล้องแยก";

    speedBtn.textContent = `GEAR ${snap.speedMode} (${snap.speedMode === 2 ? "100%" : "50%"})`;
    lightBtn.textContent = `ไฟ ${snap.lightOn ? "ON" : "OFF"} (L)`;
    lightBtn.classList.toggle("is-active", snap.lightOn);
    const hardware = state.state.health.hardware;
    manualTilt.hidden = veil;
    const canTilt = connected && !veil && !snap.estopLatched && hardware?.pantilt !== false;
    camTiltUpBtn.disabled = camTiltDownBtn.disabled = !canTilt;
    camResetBtn.disabled = !canTilt;
    lightBtn.disabled = !connected || hardware?.light === false;
    controls.querySelectorAll<HTMLButtonElement>("button").forEach(button => {
      button.disabled = !connected || snap.estopLatched || hardware?.drive === false;
    });
    camZoomInBtn.textContent = `ZOOM + (${snap.displayZoom.toFixed(1)}x)`;
    normalStopBtn.disabled = !connected || snap.estopLatched;
    tourBtn.classList.toggle("is-active", tour.tourActive);
    tourBtn.textContent = tour.tourActive ? `ทัวร์ (${tour.stepIndex + 1}/${tour.totalSteps})` : "พาทัวร์ (T)";
    controlsGuideBtn.classList.toggle("is-active", tour.showControlsGuide);
    estopBtn.classList.toggle("is-latched", snap.estopLatched);
    resetEstopBtn.hidden = !snap.estopLatched;

    vrBtn.disabled = !snap.xrSupported && !snap.xrPresenting;
    vrBtn.textContent = snap.xrPresenting ? "ออกจาก VR" : "เข้าสู่ VR (PICO 4)";
    vrHint.textContent = snap.xrPresenting
      ? "VR Session Active"
      : (snap.xrSupported ? "พร้อมเข้าสู่ PICO 4 VR" : (snap.xrUnavailableReason ?? "Desktop Simulator"));

    const v = state.state.video;
    const canRetryVideo = (v.state === "error" || v.state === "offline") && robot.source !== "mock";
    camera.textContent = v.blocked
      ? "แตะเพื่อเปิดภาพกล้อง"
      : (canRetryVideo ? `${cameraCopy[v.state]} · ลองใหม่` : cameraCopy[v.state]);
    camera.disabled = !v.blocked && !canRetryVideo;
    const stream = v.state === "live" || v.state === "reconnecting" ? video.element.srcObject : null;
    if (stream !== attached) {
      attached = stream;
      view?.attachVideo(stream ? video.element : null);
      if (!view) video.element.hidden = !stream;
    }
    if (debugOpen) renderDebug();
  }

  function mount(): void {
    active = true;
    room.replaceChildren(
        stage,
        h("header", { class: "drive-header" },
          h("div", { class: "header-left" },
            h("button", { onclick: events.back }, "← หน้าหลัก"),
            h("div", { class: "header-title" }, h("h1", {}, "ห้องขับ 360°"), h("span", { class: "robot-name" }, robot.name)),
            runtimeBadge),
          h("div", { class: "mode-picker" },
            h("div", { class: "mode-switch", role: "group", "aria-label": "โหมดควบคุม" }, modeDriveBtn, modeVeilBtn),
            modeHint),
          h("div", { class: "header-right" }, takeoverBtn, reconnectBtn, connection, vrBtn, debugToggleBtn)),
        debugDrawer,
        h("div", { class: "drive-footer" },
          h("div", { class: "view-controls" },
            h("div", { class: "sim-bar" }, camera, lightBtn, camZoomOutBtn, camZoomInBtn,
              h("button", { type: "button", onclick: () => view?.recenter() }, "จัดมุมมองใหม่ (R)"),
            ),
            manualTilt,
            h("div", { class: "status-bar" }, tourBtn, controlsGuideBtn, vrHint),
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
      });
    } catch {
      stage.replaceChildren(video.element, h("p", { class: "fallback-note" }, "เบราว์เซอร์นี้เปิดห้อง 3D ไม่ได้"));
      video.element.hidden = true;
      lookHint.hidden = true;
    }

    events.connecting();
    root.querySelector("h1")?.focus();
    commands.start();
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
    document.removeEventListener("visibilitychange", onVisibility);
  }

  window.addEventListener("keydown", onDown);
  window.addEventListener("keyup", onUp);
  window.addEventListener("blur", stopMotion);
  window.addEventListener("pagehide", dispose);
  document.addEventListener("visibilitychange", onVisibility);
  link.start();
  return dispose;
}
