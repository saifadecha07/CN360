import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

import { companionFace } from "./companionFace";
import { createCompanionMotion, playCompanionChime, type CompanionGesture, type CompanionReaction } from "./companionMotion";
import type { Mood } from "../cockpit/companionAdvice";

export type { CompanionReaction };

export async function showCompanion(host: HTMLElement, signal: AbortSignal, getMood?: () => Mood) {
  if (signal.aborted) return;
  const { scene: robot, animations } = await new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}veil/companion.glb`);
  function releaseModel() {
    robot.traverse(part => {
      if (part instanceof THREE.InstancedMesh) part.dispose();
      if (part instanceof THREE.Mesh) {
        part.geometry.dispose();
        for (const mat of [part.material].flat()) mat.dispose();
      }
    });
  }
  if (signal.aborted) return releaseModel();
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const canvas = renderer.domElement;
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "button");
  canvas.setAttribute("aria-label", "VEIL Robot Companion สามมิติ แตะเพื่อทักทาย แตะรัว ๆ เพื่อจั๊กจี้ กดค้างเพื่อกอด");
  host.prepend(canvas);

  const scene = new THREE.Scene();
  const studio = new RoomEnvironment();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(studio, .035);
  scene.environment = env.texture;
  studio.dispose();
  pmrem.dispose();
  const key = new THREE.DirectionalLight(0xfff1df, 2.05);
  key.position.set(-3, 5, 4);
  const rim = new THREE.DirectionalLight(0xe8d6ae, 0.85);
  rim.position.set(3.4, 3.6, -3.4);
  const wineBounce = new THREE.PointLight(0x6b172a, 0.55, 14, 1.4);
  wineBounce.position.set(-1.5, 0.2, 3.0);
  scene.add(robot, key, rim, wineBounce);

  // Keep mascot view fixed on the discovery page so users cannot drag, pan, or rotate it.
  const camera = new THREE.OrthographicCamera(-2, 2, 2, -2, .1, 40);
  camera.position.set(2.4, 2.95, 8);
  camera.lookAt(0, 2.01, 0);

  const setFace = getMood ? companionFace(robot) : null;
  const motion = createCompanionMotion(robot, animations);
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  const draw = () => {
    if (setFace && getMood) setFace(motion.resolveMood(getMood()));
    renderer.render(scene, camera);
  };

  // Discovery status drives ambient posture plus a one-off cue on each change
  // (found → jump, searching → scan, problem → droop). No pointer tracking.
  const MOOD_CUES: Partial<Record<Mood, CompanionGesture>> = {
    happy: "jump", thinking: "scan", concerned: "droop", alert: "droop",
  };
  let lastMood = getMood?.();
  if (lastMood) motion.setAmbientMood(lastMood);
  function onMoodChange() {
    const next = getMood?.();
    if (next && next !== lastMood) {
      motion.setAmbientMood(next);
      const cue = MOOD_CUES[next];
      if (cue && !reduced.matches) motion.cue(cue);
      lastMood = next;
    }
    draw();
  }

  let reactTimer: number | undefined;
  function triggerReaction(kind?: CompanionGesture) {
    const reaction = motion.trigger(kind);
    playCompanionChime(reaction.gesture);
    host.classList.add("is-reacting");
    window.clearTimeout(reactTimer);
    reactTimer = window.setTimeout(() => host.classList.remove("is-reacting"), 1050);
    host.dispatchEvent(new CustomEvent<CompanionReaction>("companionreact", { detail: reaction }));
    if (reduced.matches) motion.update(0, true);
    draw();
  }

  let downX = 0;
  let downY = 0;
  let suppressClick = false;
  let holdTimer: number | undefined;
  let tapTimes: number[] = [];

  function hitsRobot(event: PointerEvent): boolean {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -(((event.clientY - rect.top) / rect.height) * 2 - 1);
    raycaster.setFromCamera(pointer, camera);
    return raycaster.intersectObject(robot, true).length > 0;
  }
  function endPress() {
    window.clearTimeout(holdTimer);
    holdTimer = undefined;
    motion.setPressed(false);
    host.classList.remove("is-pressed");
  }

  host.addEventListener("moodchange", onMoodChange, { signal });
  canvas.addEventListener("pointerdown", event => {
    downX = event.clientX;
    downY = event.clientY;
    suppressClick = false;
    if (!hitsRobot(event)) return;
    motion.setPressed(true);
    host.classList.add("is-pressed");
    window.clearTimeout(holdTimer);
    // Long-press (≈0.6 s) on Lom = hug; the click that follows is swallowed.
    holdTimer = window.setTimeout(() => {
      holdTimer = undefined;
      suppressClick = true;
      motion.setPressed(false);
      triggerReaction("hug");
    }, 600);
  }, { signal });
  canvas.addEventListener("pointermove", event => {
    if (event.buttons > 0 && Math.hypot(event.clientX - downX, event.clientY - downY) > 10) {
      suppressClick = true;
      endPress();
    }
    // Hover only lifts and brightens Lom; it never turns toward the pointer.
    const hit = hitsRobot(event);
    motion.setHovered(hit);
    host.classList.toggle("is-hovered", hit);
  }, { signal });
  canvas.addEventListener("pointerup", endPress, { signal });
  canvas.addEventListener("pointercancel", endPress, { signal });
  canvas.addEventListener("pointerleave", () => {
    endPress();
    motion.setHovered(false);
    host.classList.remove("is-hovered");
  }, { signal });
  canvas.addEventListener("click", event => {
    if (suppressClick && event.detail > 0) {
      suppressClick = false;
      return;
    }
    suppressClick = false;
    // Three quick taps within 1.2 s = tickle (giggle); otherwise cycle greetings.
    const now = performance.now();
    tapTimes = [...tapTimes.filter(t => now - t < 1200), now];
    if (tapTimes.length >= 3) {
      tapTimes = [];
      triggerReaction("giggle");
    } else {
      triggerReaction();
    }
  }, { signal });
  canvas.addEventListener("keydown", event => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    triggerReaction();
  }, { signal });

  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    const half = Math.max(2.24, 1.52 * h / w);
    camera.top = half;
    camera.bottom = -half;
    camera.right = half * w / h;
    camera.left = -camera.right;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    draw();
  }
  let previous = 0;
  let visible = true;
  function animate(time: number) {
    const dt = previous ? Math.min((time - previous) / 1000, .12) : 0;
    previous = time;
    motion.update(dt, reduced.matches);
    draw();
  }
  function updatePlayback() {
    previous = 0;
    renderer.setAnimationLoop(reduced.matches || document.hidden || !visible ? null : animate);
    if (reduced.matches) motion.update(0, true);
    draw();
  }
  reduced.addEventListener("change", updatePlayback, { signal });
  document.addEventListener("visibilitychange", updatePlayback, { signal });
  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    updatePlayback();
  });
  visibility.observe(host);
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  updatePlayback();
  signal.addEventListener("abort", () => {
    window.clearTimeout(reactTimer);
    window.clearTimeout(holdTimer);
    host.classList.remove("is-hovered", "is-reacting", "is-pressed");
    visibility.disconnect();
    observer.disconnect();
    renderer.setAnimationLoop(null);
    motion.dispose();
    releaseModel();
    env.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    canvas.remove();
  }, { once: true });
}
