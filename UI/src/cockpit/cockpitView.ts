/**
 * VEIL 3D Cockpit Runtime View — one 3D cockpit shared by PICO 4 WebXR and Desktop Simulator.
 */
import * as THREE from "three";
import { quatToHead } from "../services/locomotion";
import { clamp } from "../services/protocol";
import { wireLog } from "../services/wireLog";
import { createRenderer, disposeTree, type RendererHandle, type RenderQualityProfile } from "../three/renderer";
import { CockpitRoom, type CockpitActionId } from "./cockpitRoom";
import type { CockpitController } from "./safetyController";
import { TourController } from "./tourGuide";
import { SpatialInteraction, type InteractionMethod, type XRControllerDiag } from "./xrInteraction";

const DEG = Math.PI / 180;

function resolveDesktopProfile(): RenderQualityProfile {
  try {
    const q = new URLSearchParams(location.search).get("quality");
    if (q === "dev") return "desktop-dev";
    if (q === "vr") return "pico-vr";
  } catch { /* ignore */ }
  return "desktop-presentation";
}

export interface CockpitViewCallbacks {
  onNotice?(msg: string): void;
  onXRUnavailable?(err: string): void;
  onRetryVideo?(): void;
}

export class CockpitView {
  private handle: RendererHandle;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(68, 1, 0.05, 40);
  private desktopFov = 68;
  private desktopProfile: RenderQualityProfile;
  private perception = false;
  private driveBackground = new THREE.Color(0x0b0809);
  private veilBackground = new THREE.Color(0x0a0708);
  private clock = new THREE.Clock();
  private room: CockpitRoom;
  private spatial: SpatialInteraction;

  private session: XRSession | null = null;
  private enteringXR = false;
  private boundRefSpace: XRReferenceSpace | null = null;
  private onRefSpaceReset = () => {
    this.room.group.rotation.y = 0;
    this.room.group.position.set(0, 0, 0);
    if (this.hadViewerPose) {
      this.controller.onTrackingRecovered(quatToHead(this.viewerRotation), true);
    }
  };
  private look = { yaw: 0, pitch: -13 };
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
  private lastSoftwareRenderAt = 0;
  private softwareRenderKey = "";
  private forceSoftwareRender = true;

  constructor(
    private host: HTMLElement,
    private controller: CockpitController,
    readonly tour: TourController,
    private robotName: string,
    private cb: CockpitViewCallbacks = {},
  ) {
    this.desktopProfile = resolveDesktopProfile();
    this.handle = createRenderer(host, { xr: true, profile: this.desktopProfile });
    const r = this.handle.renderer;
    r.xr.setReferenceSpaceType("local");
    r.toneMappingExposure = 1.12;

    this.scene.background = this.driveBackground;
    this.scene.fog = new THREE.Fog(0x0b0809, 7.2, 16);
    this.scene.environment = this.handle.environment();
    this.scene.environmentIntensity = 0.78;
    this.scene.add(this.camera);

    this.room = new CockpitRoom({
      shadows: this.desktopProfile !== "pico-vr",
      bump: !this.handle.softwareRenderer,
      onShadowDirty: () => {
        this.handle.requestShadowUpdate();
        this.forceSoftwareRender = true;
      },
    });
    this.scene.add(this.room.group);
    this.scene.add(this.room.vrHudMesh);

    this.spatial = new SpatialInteraction(this.scene, r, this.room.targets, {
      onAction: (id, method) => this.executeAction(id, method),
      onHoldStart: (id) => this.startHold(id),
      onHoldEnd: (id) => this.endHold(id),
      onXRDrive: (drive) => {
        // Don't clobber an active 3D console button hold if thumbstick isn't pushed
        if (this.heldAction) return;
        if (drive) this.controller.setDriveInput(drive.linear, drive.angular, true, drive.strafe);
        else this.controller.releaseDrive();
      },
      onXRCamera: (tiltDelta, yawDelta = 0) => {
        // In VEIL the robot head already follows the headset; the stick only
        // aims it while follow is paused.
        if (this.controller.mode === "VEIL") {
          if (!this.controller.snapshot().headLinked) this.controller.nudgeVeilCamera(yawDelta, tiltDelta);
        }
        else this.controller.nudgeCamera(tiltDelta);
      },
      onToggleMode: () => { this.spatial.requireGripRelease(); this.controller.toggleMode(); },
      onEmergencyStop: () => this.executeAction("estop"),
      onToggleLight: () => this.controller.toggleLight(),
      onRecenter: () => this.recenter(),
      tactileAudio: () => this.controller.mode !== "VEIL",
    });

    this.controller.setRecenterHook(() => this.applyRecenter());
    this.bindDesktopControls();

    this.handle.onResize((w, h) => {
      this.camera.aspect = w / h;
      this.updateProjection();
    });
    r.setAnimationLoop((_t, frame) => this.frame(frame));
  }

  get presenting(): boolean {
    return this.handle.renderer.xr.isPresenting;
  }

  get controllerDiag(): XRControllerDiag {
    return this.spatial.diag;
  }

  get qualityProfile(): RenderQualityProfile {
    return this.handle.profile;
  }

  attachVideo(video: HTMLVideoElement | null): void {
    this.room.attachVideo(video);
    this.forceSoftwareRender = true;
  }

  setPerceptionVolume(value: number): void {
    this.room.embodiment.setVolume(value);
  }

  private updateProjection(): void {
    if (this.perception) {
      const fitted = 2 * Math.atan(0.90 / this.camera.aspect) / DEG;
      this.camera.fov = Math.min(114, Math.max(this.desktopFov - 6, fitted));
    } else {
      const portraitBoost = this.camera.aspect < 1.1
        ? Math.min(22, (1.1 - this.camera.aspect) * 44)
        : 0;
      this.camera.fov = Math.min(86, this.desktopFov + portraitBoost);
    }
    this.camera.updateProjectionMatrix();
  }

  recenter(): void {
    this.controller.recenterView();
  }

  private applyRecenter(): void {
    if (this.presenting) {
      const raw = this.hadViewerPose ? quatToHead(this.viewerRotation) : this.rawViewerHead();
      this.room.group.rotation.y = -raw.yaw * DEG;
      if (this.hadViewerPose) {
        this.room.group.position.set(
          this.viewerPosition.x,
          clamp(this.viewerPosition.y, -0.25, 0.25),
          this.viewerPosition.z,
        );
      }
      this.room.group.updateMatrixWorld();
    } else {
      this.look.yaw = 0;
      this.look.pitch = this.perception ? -8 : -13;
      this.room.group.rotation.y = 0;
      this.room.group.position.set(0, 0, 0);
    }
    this.forceSoftwareRender = true;
  }

  async enterXR(): Promise<void> {
    if (this.session || this.enteringXR) return;
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (!xr) {
      const msg = "WebXR not available. Open VEIL in PICO Browser over HTTPS.";
      this.controller.onXRSessionState("error", msg);
      this.cb.onXRUnavailable?.(msg);
      throw new Error(msg);
    }
    this.enteringXR = true;
    this.controller.onXRSessionState("requesting");
    let session: XRSession | null = null;
    try {
      session = await xr.requestSession("immersive-vr", {
        optionalFeatures: ["local-floor", "bounded-floor"],
      });
      this.session = session;
      session.addEventListener("visibilitychange", () => {
        const vis = session?.visibilityState ?? "none";
        this.controller.onXRTrackingState(
          vis === "visible" ? (this.hadViewerPose ? "tracking" : "lost") : "lost",
          vis,
        );
        if (vis !== "visible") {
          this.spatial.clearXRHolds();
          this.spatial.requireGripRelease();
          this.heldAction = null;
          this.controller.onTrackingGap();
        }
      });
      session.addEventListener("end", () => {
        if (this.boundRefSpace) {
          this.boundRefSpace.removeEventListener("reset", this.onRefSpaceReset);
          this.boundRefSpace = null;
        }
        this.session = null;
        this.hadViewerPose = false;
        this.trackingInterrupted = false;
        this.room.group.rotation.y = 0;
        this.room.group.position.set(0, 0, 0);
        this.camera.position.set(0, 0, 0);
        this.camera.aspect = Math.max(1, this.host.clientWidth) / Math.max(1, this.host.clientHeight);
        this.updateProjection();
        this.handle.setQualityProfile(this.desktopProfile);
        this.room.setShadowsEnabled(this.desktopProfile !== "pico-vr");
        this.handle.requestShadowUpdate();
        this.spatial.clearXRHolds();
        this.heldAction = null;
        this.controller.onXRChange(false);
      });
      const r = this.handle.renderer;
      this.handle.setQualityProfile("pico-vr");
      this.room.setShadowsEnabled(false);
      this.handle.requestShadowUpdate();
      await r.xr.setSession(session);
      const refSpace = r.xr.getReferenceSpace();
      if (refSpace) {
        this.boundRefSpace = refSpace;
        refSpace.addEventListener("reset", this.onRefSpaceReset);
      }
      try {
        const xrMgr = r.xr as THREE.WebXRManager & { setFoveation?: (v: number) => void };
        xrMgr.setFoveation?.(1);
      } catch { /* foveation optional */ }
      const selectedMode = this.controller.mode;
      this.controller.normalStop();
      this.controller.onXRChange(true);
      this.controller.setMode(selectedMode);
      this.controller.onXRTrackingState("tracking", session.visibilityState);
      this.tour.setControlsGuide(selectedMode === "DRIVE");
      this.applyRecenter();
    } catch (err) {
      if (session && !this.presenting) {
        await session.end().catch(() => {});
      }
      this.session = null;
      const msg = err instanceof Error ? err.message : String(err);
      this.controller.onXRSessionState("error", msg);
      throw err;
    } finally {
      this.enteringXR = false;
    }
  }

  exitXR(): void {
    void this.session?.end();
  }

  private executeAction(id: CockpitActionId, method: InteractionMethod = "desktop"): void {
    switch (id) {
      case "veil-test":
        this.room.embodiment.confirmTest();
        break;
      case "veil-retry-video":
        this.cb.onRetryVideo?.();
        break;
      case "vr-test":
        this.room.recordTestInteraction(method);
        this.cb.onNotice?.(`VR Test (${method.toUpperCase()}) #${this.room.testInteraction.count} · Safe local feedback`);
        break;
      case "veil-drive":
      case "mode-drive": this.spatial.requireGripRelease(); this.controller.setMode("DRIVE"); break;
      case "mode-veil": this.spatial.requireGripRelease(); this.controller.setMode("VEIL"); break;
      case "veil-recenter":
      case "recenter": this.recenter(); break;
      case "toggle-vr":
        if (this.presenting) this.exitXR();
        else void this.enterXR().catch((err) => this.cb.onNotice?.(err instanceof Error ? err.message : String(err)));
        break;
      case "veil-stop":
      case "estop": this.spatial.requireGripRelease(); this.controller.emergencyStop(); break;
      case "estop-reset": this.controller.resetEmergencyStop(); break;
      case "move-stop": this.spatial.requireGripRelease(); this.controller.normalStop(); break;
      case "speed-toggle": this.controller.toggleSpeedMode(); break;
      case "cam-reset": this.controller.resetCamera(); break;
      case "cam-light": this.controller.toggleLight(); break;
      case "veil-zoom-in":
      case "cam-zoom-in": this.controller.adjustDisplayZoom(0.25); break;
      case "veil-zoom-out":
      case "cam-zoom-out": this.controller.adjustDisplayZoom(-0.25); break;
      case "cam-tilt-up": this.controller.nudgeCamera(-6); break;
      case "cam-tilt-down": this.controller.nudgeCamera(6); break;
      case "toggle-tour": this.tour.toggleTour(); break;
      case "veil-follow": this.controller.toggleHeadFollow(); break;
      case "veil-controls":
      case "toggle-controls":
        this.tour.toggleControlsGuide();
        break;
      case "controls-close": this.tour.setControlsGuide(false); break;
      case "tour-prev": this.tour.prevStep(); break;
      case "tour-next": this.tour.nextStep(); break;
      case "tour-exit": this.tour.stopTour(); break;
      case "companion-interact":
        this.room.pokeCompanion();
        this.forceSoftwareRender = true;
        break;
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
      if (e.button !== 0 || this.presenting) return;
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
      if (this.presenting) return;
      const ndc = toNdc(e);
      if (dragging) {
        if (Math.hypot(e.clientX - downX, e.clientY - downY) >= 5) {
          moved = true;
        }
        const k = 0.16 * (this.camera.fov / 75);
        const dx = e.clientX - lx;
        const dy = e.clientY - ly;
        if (this.controller.mode === "VEIL") {
          // In VEIL, dragging the view is a physical pan/tilt command.
          this.controller.nudgeVeilCamera(dx * k, dy * k);
        } else {
          this.look.yaw += dx * k;
          this.look.pitch = clamp(this.look.pitch + dy * k, -80, 80);
        }
        lx = e.clientX;
        ly = e.clientY;
      } else {
        const hover = this.spatial.updateDesktopPointer(ndc.x, ndc.y, this.camera);
        el.style.cursor = hover ? "pointer" : "grab";
      }
    };

    const onUp = (e: PointerEvent) => {
      if (this.presenting) {
        dragging = false;
        hit3DOnDown = false;
        return;
      }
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
      this.desktopFov = clamp(this.desktopFov + Math.sign(e.deltaY) * 4, 32, 92);
      this.updateProjection();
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

    this.setPerceptionMode();
    if (!this.presenting) {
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
      this.controller.onXRTrackingState(
        pose.emulatedPosition ? "limited" : "tracking",
        this.session?.visibilityState ?? "visible",
      );
      this.controller.onHeadPose(head, dt);
      this.room.group.updateMatrixWorld();
      this.room.embodiment.anchorOptics(this.viewerPosition, this.viewerRotation);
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
      this.controller.onXRTrackingState("lost", this.session?.visibilityState ?? "none");
      this.controller.onTrackingGap();
    } else if (this.presenting) {
      this.controller.onXRTrackingState("lost", this.session?.visibilityState ?? "none");
    } else if (!this.presenting) {
      this.camera.getWorldPosition(this.viewerPosition);
      this.camera.getWorldQuaternion(this.viewerRotation);
      this.room.embodiment.anchorOptics(null, null);
      this.controller.onHeadPose(this.rawViewerHead(), dt);
    }

    this.hadViewerPose = Boolean(pose);
    const snap = this.controller.snapshot();
    this.setPerceptionMode();
    this.room.embodiment.update(dt, this.perception, snap, this.controller.store.state);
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
        aspect: this.camera.aspect,
        xrDiag: this.spatial.diag,
      },
    );

    const appState = this.controller.store.state;
    const swKey = `${this.look.yaw.toFixed(2)}|${this.look.pitch.toFixed(2)}|${this.camera.fov.toFixed(2)}|${snap.mode}|${this.perception}|${this.controller.mode}|${this.tour.tourActive}|${this.tour.stepIndex}|${this.tour.showControlsGuide}|${snap.estopLatched}|${snap.driveArmed}|${snap.headLinked}|${snap.lightOn}|${snap.speedMode}|${snap.displayZoom}|${appState.video.state}|${this.spatial.activeHoverId ?? ""}|${this.room.companionAnimating}`;
    if (!this.handle.softwareRenderer || this.presenting) {
      this.handle.renderer.render(this.scene, this.camera);
    } else if (
      this.forceSoftwareRender ||
      swKey !== this.softwareRenderKey ||
      appState.video.state === "live" ||
      this.room.companionAnimating ||
      (this.tour.tourActive && now - this.lastSoftwareRenderAt >= 250) ||
      now - this.lastSoftwareRenderAt >= 2500
    ) {
      this.forceSoftwareRender = false;
      this.softwareRenderKey = swKey;
      this.lastSoftwareRenderAt = now;
      this.handle.renderer.render(this.scene, this.camera);
    }
  }

  private setPerceptionMode(): void {
    const perception = this.controller.mode === "VEIL";
    if (perception === this.perception) return;
    this.perception = perception;
    this.room.setPerception(perception);
    this.scene.background = perception ? this.veilBackground : this.driveBackground;
    this.scene.environmentIntensity = perception ? 0.56 : 0.72;
    if (!this.presenting) {
      this.look.yaw = 0;
      this.look.pitch = perception ? -8 : -13;
      this.updateProjection();
    }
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
