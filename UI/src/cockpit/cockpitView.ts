/**
 * VEIL 3D Cockpit Runtime View — one 3D cockpit shared by PICO 4 WebXR and Desktop Simulator.
 */
import * as THREE from "three";
import { quatToHead } from "../services/locomotion";
import { clamp } from "../services/protocol";
import { wireLog } from "../services/wireLog";
import { createRenderer, disposeTree, type RendererHandle } from "../three/renderer";
import { CockpitRoom, type CockpitActionId } from "./cockpitRoom";
import type { CockpitController } from "./safetyController";
import { TourController } from "./tourGuide";
import { SpatialInteraction, type XRControllerDiag } from "./xrInteraction";

const DEG = Math.PI / 180;

export interface CockpitViewCallbacks {
  onNotice?(msg: string): void;
  onXRUnavailable?(err: string): void;
}

export class CockpitView {
  private handle: RendererHandle;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(75, 1, 0.05, 40);
  private clock = new THREE.Clock();
  private room: CockpitRoom;
  private spatial: SpatialInteraction;

  private session: XRSession | null = null;
  private look = { yaw: 0, pitch: -6 };
  private tourDesktopTarget: { yaw: number; pitch: number } | null = null;
  private hadViewerPose = false;
  private trackingInterrupted = false;
  private heldAction: CockpitActionId | null = null;
  private cleanup: Array<() => void> = [];
  private tmpEuler = new THREE.Euler(0, 0, 0, "YXZ");
  private tmpHudPos = new THREE.Vector3();
  private viewerPosition = new THREE.Vector3();
  private viewerRotation = new THREE.Quaternion();

  private fpsFrames = 0;
  private fpsWindowStart = performance.now();

  constructor(
    private host: HTMLElement,
    private controller: CockpitController,
    readonly tour: TourController,
    private robotName: string,
    private cb: CockpitViewCallbacks = {},
  ) {
    this.handle = createRenderer(host, { xr: true, shadows: false });
    const r = this.handle.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    r.xr.setReferenceSpaceType("local");
    r.toneMappingExposure = 1.08;

    this.scene.background = new THREE.Color(0x090504);
    this.scene.fog = new THREE.Fog(0x090504, 6.5, 14);
    this.scene.environment = this.handle.environment();
    this.scene.environmentIntensity = 0.42;
    this.scene.add(this.camera);

    this.room = new CockpitRoom();
    this.scene.add(this.room.group);
    this.scene.add(this.room.vrHudMesh);

    this.cleanup.push(
      this.tour.subscribe(() => {
        const stop = this.tour.currentStop;
        if (!this.presenting && stop) {
          this.tourDesktopTarget = { ...stop.desktopLook };
        } else if (!stop) {
          this.tourDesktopTarget = null;
        }
      }),
    );

    this.spatial = new SpatialInteraction(this.scene, r, this.room.targets, {
      onAction: (id) => this.executeAction(id),
      onHoldStart: (id) => this.startHold(id),
      onHoldEnd: (id) => this.endHold(id),
      onXRDrive: (drive) => {
        // Don't clobber an active 3D console button hold if thumbstick isn't pushed
        if (this.heldAction) return;
        if (drive) this.controller.setDriveInput(drive.linear, drive.angular, true);
        else this.controller.releaseDrive();
      },
      onXRCamera: (tiltDelta) => this.controller.nudgeCamera(tiltDelta),
      onToggleMode: () => { this.spatial.requireGripRelease(); this.controller.toggleMode(); },
      onEmergencyStop: () => this.executeAction("estop"),
      onToggleLight: () => this.controller.toggleLight(),
      onRecenter: () => this.recenter(),
    });

    this.controller.setRecenterHook(() => this.applyRecenter());
    this.bindDesktopControls();

    this.handle.onResize((w, h) => {
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    });
    r.setAnimationLoop((_t, frame) => this.frame(frame));
  }

  get presenting(): boolean {
    return this.handle.renderer.xr.isPresenting;
  }

  get controllerDiag(): XRControllerDiag {
    return this.spatial.diag;
  }

  attachVideo(video: HTMLVideoElement | null): void {
    this.room.attachVideo(video);
  }

  recenter(): void {
    this.controller.recenterView();
  }

  private applyRecenter(): void {
    if (this.presenting) {
      const raw = this.rawViewerHead();
      this.room.group.rotation.y = -raw.yaw * DEG;
    } else {
      this.look.yaw = 0;
      this.look.pitch = -6;
      this.room.group.rotation.y = 0;
    }
  }

  async enterXR(): Promise<void> {
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (!xr) {
      const msg = "WebXR not available. Open VEIL in PICO Browser over HTTPS.";
      this.cb.onXRUnavailable?.(msg);
      throw new Error(msg);
    }
    const session = await xr.requestSession("immersive-vr", {
      optionalFeatures: ["local-floor", "bounded-floor"],
    });
    this.session = session;
    session.addEventListener("end", () => {
      this.session = null;
      this.hadViewerPose = false;
      this.trackingInterrupted = false;
      this.room.group.rotation.y = 0;
      this.spatial.clearXRHolds();
      this.heldAction = null;
      this.controller.onXRChange(false);
    });
    const r = this.handle.renderer;
    await r.xr.setSession(session);
    try {
      const xrMgr = r.xr as THREE.WebXRManager & { setFoveation?: (v: number) => void };
      xrMgr.setFoveation?.(1);
    } catch { /* foveation optional */ }
    this.controller.setMode("DRIVE");
    this.controller.onXRChange(true);
    // Show PICO 4 controller guide in VR comfort zone on session entry (dismissible anytime)
    this.tour.setControlsGuide(true);
    this.applyRecenter();
  }

  exitXR(): void {
    void this.session?.end();
  }

  private executeAction(id: CockpitActionId): void {
    switch (id) {
      case "mode-drive": this.spatial.requireGripRelease(); this.controller.setMode("DRIVE"); break;
      case "mode-veil": this.spatial.requireGripRelease(); this.controller.setMode("VEIL"); break;
      case "recenter": this.recenter(); break;
      case "toggle-vr":
        if (this.presenting) this.exitXR();
        else void this.enterXR().catch((err) => this.cb.onNotice?.(err instanceof Error ? err.message : String(err)));
        break;
      case "estop": this.spatial.requireGripRelease(); this.controller.emergencyStop(); break;
      case "estop-reset": this.controller.resetEmergencyStop(); break;
      case "move-stop": this.spatial.requireGripRelease(); this.controller.normalStop(); break;
      case "speed-toggle": this.controller.toggleSpeedMode(); break;
      case "cam-reset": this.controller.resetCamera(); break;
      case "cam-light": this.controller.toggleLight(); break;
      case "cam-zoom-in": this.controller.adjustDisplayZoom(0.25); break;
      case "cam-zoom-out": this.controller.adjustDisplayZoom(-0.25); break;
      case "cam-tilt-up": this.controller.nudgeCamera(-6); break;
      case "cam-tilt-down": this.controller.nudgeCamera(6); break;
      case "toggle-tour": this.tour.toggleTour(); break;
      case "toggle-controls": this.tour.toggleControlsGuide(); break;
      case "controls-close": this.tour.setControlsGuide(false); break;
      case "tour-prev": this.tour.prevStep(); break;
      case "tour-next": this.tour.nextStep(); break;
      case "tour-exit": this.tour.stopTour(); break;
      default: break;
    }
  }

  private startHold(id: CockpitActionId): void {
    this.heldAction = id;
    const vec = holdVector(id);
    if (vec) this.controller.setDriveInput(vec.linear, vec.angular, true);
  }

  private endHold(id: CockpitActionId): void {
    if (this.heldAction === id) {
      this.heldAction = null;
      this.controller.releaseDrive();
    }
  }

  private rawViewerHead(): { yaw: number; pitch: number; roll: number } {
    if (this.presenting) {
      const xrCam = this.handle.renderer.xr.getCamera();
      return quatToHead(xrCam.quaternion);
    }
    return { yaw: -this.look.yaw, pitch: -this.look.pitch, roll: 0 };
  }

  private bindDesktopControls(): void {
    const el = this.handle.canvas;
    let dragging = false;
    let downX = 0, downY = 0, lx = 0, ly = 0;
    let moved = false;
    let hit3DOnDown = false;

    const toNdc = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
        y: -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
      };
    };

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      el.setPointerCapture(e.pointerId);
      downX = lx = e.clientX;
      downY = ly = e.clientY;
      moved = false;
      const ndc = toNdc(e);
      // Only start hold immediately if hovering a holdable movement button
      const hover = this.spatial.updateDesktopPointer(ndc.x, ndc.y, this.camera);
      if (hover && holdVector(hover)) {
        hit3DOnDown = this.spatial.desktopDown(ndc.x, ndc.y, this.camera);
        dragging = false;
      } else {
        hit3DOnDown = false;
        dragging = true;
        el.style.cursor = "grabbing";
      }
    };

    const onMove = (e: PointerEvent) => {
      const ndc = toNdc(e);
      if (dragging) {
        if (Math.hypot(e.clientX - downX, e.clientY - downY) >= 5) {
          moved = true;
          this.tourDesktopTarget = null;
        }
        const k = 0.16 * (this.camera.fov / 75);
        this.look.yaw += (e.clientX - lx) * k;
        this.look.pitch = clamp(this.look.pitch + (e.clientY - ly) * k, -80, 80);
        lx = e.clientX;
        ly = e.clientY;
      } else {
        const hover = this.spatial.updateDesktopPointer(ndc.x, ndc.y, this.camera);
        el.style.cursor = hover ? "pointer" : "grab";
      }
    };

    const onUp = (e: PointerEvent) => {
      if (hit3DOnDown) {
        this.spatial.desktopUp();
      } else if (dragging && !moved) {
        const ndc = toNdc(e);
        this.spatial.desktopDown(ndc.x, ndc.y, this.camera);
        this.spatial.desktopUp();
      }
      dragging = false;
      hit3DOnDown = false;
      const ndc = toNdc(e);
      const hover = this.spatial.updateDesktopPointer(ndc.x, ndc.y, this.camera);
      el.style.cursor = hover ? "pointer" : "grab";
    };

    const onWheel = (e: WheelEvent) => {
      if (this.presenting) return;
      e.preventDefault();
      this.camera.fov = clamp(this.camera.fov + Math.sign(e.deltaY) * 4, 42, 92);
      this.camera.updateProjectionMatrix();
    };

    el.style.cursor = "grab";
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerup", onUp);
    el.addEventListener("pointercancel", onUp);
    el.addEventListener("wheel", onWheel, { passive: false });

    this.cleanup.push(() => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerup", onUp);
      el.removeEventListener("pointercancel", onUp);
      el.removeEventListener("wheel", onWheel);
    });
  }

  private frame(frame?: XRFrame): void {
    const dt = Math.min(this.clock.getDelta(), 0.1);

    // Track real FPS
    this.fpsFrames += 1;
    const now = performance.now();
    if (now - this.fpsWindowStart >= 500) {
      const fps = (this.fpsFrames * 1000) / (now - this.fpsWindowStart);
      this.controller.setFps(fps);
      this.fpsFrames = 0;
      this.fpsWindowStart = now;
    }

    if (!this.presenting) {
      if (this.tourDesktopTarget) {
        this.look.yaw = THREE.MathUtils.damp(this.look.yaw, this.tourDesktopTarget.yaw, 5.5, dt);
        this.look.pitch = THREE.MathUtils.damp(this.look.pitch, this.tourDesktopTarget.pitch, 5.5, dt);
      }
      this.camera.rotation.set(this.look.pitch * DEG, this.look.yaw * DEG, 0, "YXZ");
    }

    const referenceSpace = this.handle.renderer.xr.getReferenceSpace();
    const pose = this.presenting && frame && referenceSpace ? frame.getViewerPose(referenceSpace) : null;
    if (pose) {
      const { position, orientation } = pose.transform;
      this.viewerPosition.set(position.x, position.y, position.z);
      this.viewerRotation.set(orientation.x, orientation.y, orientation.z, orientation.w);
      const head = quatToHead(this.viewerRotation);
      if (this.trackingInterrupted) {
        this.controller.onTrackingRecovered(head);
        this.trackingInterrupted = false;
      }
      this.controller.onHeadPose(head, dt);
      if (this.session) this.spatial.updateXR(this.session);
      this.tmpEuler.setFromQuaternion(this.viewerRotation, "YXZ");
      const yaw = this.tmpEuler.y;
      this.tmpHudPos.set(Math.sin(yaw) * -1.18, -0.56, Math.cos(yaw) * -1.18).add(this.viewerPosition);
      this.room.vrHudMesh.position.lerp(this.tmpHudPos, 0.12);
      this.room.vrHudMesh.lookAt(this.viewerPosition);
    } else if (this.hadViewerPose) {
      this.spatial.clearXRHolds();
      this.spatial.requireGripRelease();
      this.heldAction = null;
      this.trackingInterrupted = true;
      this.controller.onTrackingGap();
    } else if (!this.presenting) {
      this.camera.getWorldPosition(this.viewerPosition);
      this.camera.getWorldQuaternion(this.viewerRotation);
      this.controller.onHeadPose(this.rawViewerHead(), dt);
    }

    this.hadViewerPose = Boolean(pose);
    const snap = this.controller.snapshot();
    this.room.setViewerDisplay(
      this.viewerPosition, this.viewerRotation,
      snap.mode === "VEIL" && (!this.presenting || Boolean(pose)),
    );
    const wire = wireLog.recent(7).map((w) => `${w.dir.toUpperCase()} ${w.text}`);
    this.room.update(
      dt,
      snap,
      this.controller.store.state,
      this.robotName,
      wire,
      this.spatial.activeHoverId,
      {
        showControls: this.tour.showControlsGuide,
        tourStop: this.tour.currentStop,
        tourIndex: this.tour.stepIndex,
        tourTotal: this.tour.totalSteps,
        xrDiag: this.spatial.diag,
      },
    );

    this.handle.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.exitXR();
    this.cleanup.forEach((f) => f());
    this.spatial.dispose();
    this.room.dispose();
    disposeTree(this.scene);
    this.handle.dispose();
    this.host.replaceChildren();
  }
}

function holdVector(id: CockpitActionId): { linear: number; angular: number } | null {
  switch (id) {
    case "move-fwd": return { linear: 0.65, angular: 0 };
    case "move-back": return { linear: -0.65, angular: 0 };
    case "move-left": return { linear: 0, angular: -0.65 };
    case "move-right": return { linear: 0, angular: 0.65 };
    default: return null;
  }
}
