import * as THREE from "three";
import type { Mood } from "../cockpit/companionAdvice";

export type CompanionGesture =
  | "wave" | "spin" | "nod" | "peek"        // tap cycle
  | "jump" | "giggle" | "hug"               // special interactions
  | "scan" | "stretch" | "droop";           // ambient / status cues

export interface CompanionReaction {
  gesture: CompanionGesture;
  mood: Mood;
  caption: string;
}

const REACTIONS: readonly CompanionReaction[] = [
  { gesture: "wave", mood: "happy", caption: "สวัสดี! พร้อมช่วยเชื่อมต่อและนำทาง 360°" },
  { gesture: "spin", mood: "curious", caption: "หมุนตัวเช็กความพร้อมรอบทิศเรียบร้อย!" },
  { gesture: "nod", mood: "focused", caption: "รับทราบครับ เลือกหุ่นยนต์เพื่อเข้าห้องขับได้เลย" },
  { gesture: "peek", mood: "curious", caption: "กำลังสแตนด์บายรับคำสั่งและดูแลระบบให้อยู่ครับ" },
  { gesture: "jump", mood: "happy", caption: "เย้! เจอหุ่นยนต์แล้ว พร้อมเข้าห้องขับ" },
  { gesture: "giggle", mood: "happy", caption: "ฮ่า ๆ จั๊กจี้ครับ! แตะเบา ๆ ก็พอ" },
  { gesture: "hug", mood: "happy", caption: "อุ่นใจจัง ขอบคุณที่แวะมาทักนะครับ" },
  { gesture: "scan", mood: "thinking", caption: "กำลังมองหาหุ่นยนต์ในเครือข่ายรอบ ๆ…" },
  { gesture: "stretch", mood: "curious", caption: "ยืดเส้นยืดสายรอคำสั่งครับ" },
  { gesture: "droop", mood: "concerned", caption: "อืม… ยังมีบางอย่างไม่พร้อม ลองดูคำแนะนำด้านขวานะครับ" },
];

/** Gestures cycled by a plain tap/click. */
const TAP_CYCLE: readonly CompanionGesture[] = ["wave", "spin", "nod", "peek"];
/** Gestures Lom plays on its own while idle (never the mouse-driven kind). */
const IDLE_GESTURES: readonly CompanionGesture[] = ["scan", "stretch", "peek", "wave"];

const DURATIONS: Partial<Record<CompanionGesture, number>> = {
  spin: 1.35, jump: 1.3, giggle: 1.4, hug: 1.6, scan: 2.2, stretch: 1.7, droop: 1.6,
};

export const reactionFor = (gesture: CompanionGesture): CompanionReaction =>
  REACTIONS.find((r) => r.gesture === gesture) ?? REACTIONS[0];

const URGENT_MOODS: ReadonlySet<Mood> = new Set(["alert", "concerned"]);

const smoothStep = (t: number) => t * t * (3 - 2 * t);
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);

interface GlowEntry {
  mat: THREE.MeshStandardMaterial;
  baseIntensity: number;
  baseColor: THREE.Color;
}

export interface CompanionMotion {
  /** Trigger an expressive gesture (or cycle to the next tap gesture when omitted). */
  trigger(kind?: CompanionGesture): CompanionReaction;
  /** Play an ambient gesture without flashing a face mood (status cues, idle routine). */
  cue(kind: CompanionGesture): void;
  /** Set pointer hover state (gentle lift and perked glow only; the robot never turns toward the pointer). */
  setHovered(hovered: boolean): void;
  /** Hold a long-press "hug" squeeze while true. */
  setPressed(pressed: boolean): void;
  /** Ambient mood shapes idle posture (bouncy when happy, slow scan when thinking, low when concerned). */
  setAmbientMood(mood: Mood): void;
  /** Resolve current face mood, letting reactions flash briefly unless an urgent alert applies. */
  resolveMood(baseMood: Mood): Mood;
  /** Whether a click/tap reaction animation is currently playing. */
  readonly isReacting: boolean;
  /** Advance animations and procedural offsets by dt seconds. */
  update(dt: number, reducedMotion: boolean): void;
  /** Dispose mixer and cloned glow materials. */
  dispose(): void;
}

/**
 * Shared animation & interaction rig for VEIL's GLTF companion robot (`companion.glb`).
 * Plays the GLTF clips at responsive speeds while layering drift-free procedural
 * hop, spin, head look, nod/tilt, squash-stretch, and status ring glow pulses.
 */
export function createCompanionMotion(
  robot: THREE.Object3D,
  animations: THREE.AnimationClip[],
): CompanionMotion {
  // Wrap GLTF children in an inner pivot so caller position/scale/rotation stay untouched.
  const bodyPivot = new THREE.Group();
  bodyPivot.name = "companion-motion-pivot";
  while (robot.children.length) bodyPivot.add(robot.children[0]);
  robot.add(bodyPivot);

  const mixer = new THREE.AnimationMixer(robot);
  const actionsByName = new Map<string, THREE.AnimationAction>();
  for (const clip of animations) {
    const action = mixer.clipAction(clip);
    action.play();
    actionsByName.set(clip.name, action);
  }
  const elbowAction = actionsByName.get("Greeting elbow");
  const hoverAction = actionsByName.get("Hover carriage");

  const neck = robot.getObjectByName("Neck gimbal");
  const elbow = robot.getObjectByName("Greeting elbow");

  // Clone emissive glow materials on status indicator nodes so intensity can pulse safely.
  const glowNames = new Set(["Status light", "Status ring", "Status ring.001"]);
  const glowEntries: GlowEntry[] = [];
  const goldAccent = new THREE.Color(0xe8d6ae);
  robot.traverse((node) => {
    if (!glowNames.has(node.name) || !(node instanceof THREE.Mesh)) return;
    if (Array.isArray(node.material) || !(node.material instanceof THREE.MeshStandardMaterial)) return;
    const mat = node.material.clone();
    node.material = mat;
    glowEntries.push({
      mat,
      baseIntensity: mat.emissiveIntensity || 1,
      baseColor: mat.emissive.clone(),
    });
  });

  // Reusable math objects to avoid per-frame allocations.
  const lastNeckInv = new THREE.Quaternion();
  const lastElbowInv = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler(0, 0, 0, "YXZ");
  const tmpQuat = new THREE.Quaternion();
  const tmpColor = new THREE.Color();

  let idlePhase = 0;
  let hoverAmount = 0;
  let hovered = false;
  let pressed = false;
  let pressAmount = 0;
  let ambient: Mood = "happy";
  let moodPose = { bounce: 1, low: 0, scan: 0, pulse: 1 };
  const targetPose = { bounce: 1, low: 0, scan: 0, pulse: 1 };
  let idleTimer = 0;
  let nextIdle = 6.5;
  let idleIndex = 0;

  let reactionIndex = 0;
  let activeReaction: CompanionReaction | null = null;
  let reactionElapsed = 0;
  let reactionDuration = 1.25;
  let moodHoldRemaining = 0;
  let heldMood: Mood = "happy";

  function applyGlow(glowStrength: number, colorBlend: number): void {
    for (const entry of glowEntries) {
      entry.mat.emissiveIntensity = entry.baseIntensity * (1 + glowStrength);
      tmpColor.copy(entry.baseColor).lerp(goldAccent, colorBlend);
      entry.mat.emissive.copy(tmpColor);
    }
  }

  function resetAdditive(): void {
    if (neck) neck.quaternion.multiply(lastNeckInv);
    if (elbow) elbow.quaternion.multiply(lastElbowInv);
    lastNeckInv.identity();
    lastElbowInv.identity();
  }

  function start(chosen: CompanionReaction): void {
    activeReaction = chosen;
    reactionElapsed = 0;
    reactionDuration = DURATIONS[chosen.gesture] ?? 1.15;
    idleTimer = 0;
  }

  return {
    get isReacting() {
      return activeReaction !== null && reactionElapsed < reactionDuration;
    },

    trigger(kind) {
      const chosen = reactionFor(kind ?? TAP_CYCLE[reactionIndex++ % TAP_CYCLE.length]);
      start(chosen);
      moodHoldRemaining = 1.8;
      heldMood = chosen.mood;
      return chosen;
    },

    cue(kind) {
      start(reactionFor(kind));
    },

    setHovered(next) {
      hovered = next;
    },

    setPressed(next) {
      pressed = next;
    },

    setAmbientMood(mood) {
      ambient = mood;
      Object.assign(targetPose,
        mood === "happy" ? { bounce: 1.35, low: 0, scan: 0, pulse: 1 }
        : mood === "thinking" ? { bounce: 0.8, low: 0, scan: 1, pulse: 1.6 }
        : mood === "curious" ? { bounce: 1, low: 0, scan: 0.45, pulse: 1.1 }
        : mood === "concerned" ? { bounce: 0.45, low: 1, scan: 0, pulse: 0.8 }
        : mood === "alert" ? { bounce: 0.35, low: 0.6, scan: 0, pulse: 2.6 }
        : { bounce: 1, low: 0, scan: 0, pulse: 1 });
    },

    resolveMood(baseMood) {
      if (URGENT_MOODS.has(baseMood)) return baseMood;
      if (moodHoldRemaining > 0) return heldMood;
      return baseMood;
    },

    update(rawDt, reducedMotion) {
      const dt = Math.min(Math.max(rawDt, 0), 0.1);
      resetAdditive();

      if (moodHoldRemaining > 0) moodHoldRemaining = Math.max(0, moodHoldRemaining - dt);

      if (reducedMotion) {
        mixer.setTime(0);
        bodyPivot.position.set(0, 0, 0);
        bodyPivot.rotation.set(0, 0, 0);
        bodyPivot.scale.set(1, 1, 1);
        if (activeReaction && (reactionElapsed += dt) >= reactionDuration) activeReaction = null;
        const glow = moodHoldRemaining > 0 ? 0.65 : hovered ? 0.35 : 0;
        applyGlow(glow, moodHoldRemaining > 0 ? 0.35 : 0);
        return;
      }

      idlePhase += dt;
      const hoverLerp = 1 - Math.exp(-10 * dt);
      const poseLerp = 1 - Math.exp(-3 * dt);
      hoverAmount += ((hovered ? 1 : 0) - hoverAmount) * hoverLerp;
      pressAmount += ((pressed ? 1 : 0) - pressAmount) * (1 - Math.exp(-12 * dt));
      moodPose = {
        bounce: moodPose.bounce + (targetPose.bounce - moodPose.bounce) * poseLerp,
        low: moodPose.low + (targetPose.low - moodPose.low) * poseLerp,
        scan: moodPose.scan + (targetPose.scan - moodPose.scan) * poseLerp,
        pulse: moodPose.pulse + (targetPose.pulse - moodPose.pulse) * poseLerp,
      };

      // Autonomous idle routine: every few seconds Lom does a small act on its own.
      if (!activeReaction && !hovered && !pressed && ambient !== "alert") {
        idleTimer += dt;
        if (idleTimer >= nextIdle) {
          const next = ambient === "thinking" ? "scan" : IDLE_GESTURES[idleIndex++ % IDLE_GESTURES.length];
          start(reactionFor(next));
          nextIdle = 7 + (idleIndex % 3) * 1.7;
        }
      }

      let hopY = Math.sin(idlePhase * 2.1) * 0.012 * moodPose.bounce + hoverAmount * 0.05 - moodPose.low * 0.03;
      let spinY = 0;
      let bodyPitch = moodPose.low * 0.05;
      let bodyRoll = Math.sin(idlePhase * 1.15) * 0.022 * moodPose.bounce;
      let squashY = 1 - pressAmount * 0.12 + Math.sin(idlePhase * 2.4) * 0.006;

      // Self-driven glances (thinking = slow side-to-side scan); never follows the pointer.
      const glanceWave = Math.max(0, Math.sin(idlePhase * 0.72) - 0.55) * 2.2;
      let neckYaw = (1 - hoverAmount) * Math.sin(idlePhase * 1.8) * 0.06 * glanceWave
        + Math.sin(idlePhase * 0.9) * 0.22 * moodPose.scan;
      let neckPitch = -hoverAmount * 0.08 + moodPose.low * 0.16 + pressAmount * 0.1;
      let neckRoll = hoverAmount * Math.sin(idlePhase * 3) * 0.05 + pressAmount * 0.12;

      let elbowWaveBoost = hoverAmount * 0.55;
      let hoverSpeedBoost = hoverAmount * 0.25;
      let elbowSwing = 0;
      let elbowFlap = 0;
      let reactionGlow = 0;

      if (activeReaction) {
        reactionElapsed += dt;
        const p = Math.min(1, reactionElapsed / reactionDuration);
        const envelope = Math.sin(p * Math.PI);
        reactionGlow = envelope * 1.35;

        switch (activeReaction.gesture) {
          case "wave": {
            const bounce = Math.abs(Math.sin(p * Math.PI * 2));
            hopY += bounce * 0.20 * (1 - p * 0.25);
            squashY += Math.sin(p * Math.PI * 4) * 0.07 * (1 - p);
            bodyRoll += Math.sin(p * Math.PI * 2) * 0.08 * envelope;
            neckPitch -= 0.14 * Math.sin(p * Math.PI * 2);
            neckRoll += 0.16 * Math.sin(p * Math.PI * 3) * envelope;
            elbowWaveBoost += 2.1 * envelope;
            hoverSpeedBoost += 0.75 * envelope;
            elbowFlap += Math.sin(p * Math.PI * 6) * 0.22 * envelope;
            break;
          }
          case "spin": {
            hopY += Math.sin(p * Math.PI) * 0.34;
            spinY += easeOutCubic(p) * Math.PI * 2;
            const squish = p < 0.16 ? -0.11 * Math.sin((p / 0.16) * Math.PI)
              : p > 0.84 ? -0.13 * Math.sin(((p - 0.84) / 0.16) * Math.PI)
              : 0.06 * Math.sin(p * Math.PI);
            squashY += squish;
            neckPitch -= 0.12 * envelope;
            elbowSwing += 0.24 * envelope;
            hoverSpeedBoost += 0.9 * envelope;
            break;
          }
          case "nod": {
            const crouch = Math.sin(smoothStep(Math.min(1, p * 1.3)) * Math.PI);
            hopY += crouch * 0.14;
            squashY += Math.sin(p * Math.PI * 3) * 0.075 * (1 - p);
            neckPitch += Math.sin(p * Math.PI * 4) * 0.24 * (1 - p * 0.2);
            elbowWaveBoost += 1.2 * envelope;
            break;
          }
          case "peek": {
            hopY += Math.sin(p * Math.PI * 2) * 0.07 * envelope;
            bodyRoll += Math.sin(p * Math.PI * 3) * 0.09 * envelope;
            bodyPitch -= 0.06 * envelope;
            neckRoll += Math.sin(p * Math.PI * 3) * 0.26 * (1 - p * 0.2);
            neckYaw += Math.cos(p * Math.PI * 2) * 0.16 * envelope;
            elbowWaveBoost += 0.85 * envelope;
            break;
          }
          case "jump": {
            // Crouch → big leap → squash landing → little hop.
            const crouch = p < 0.18 ? Math.sin((p / 0.18) * Math.PI) : 0;
            const air = p >= 0.18 && p < 0.7 ? Math.sin(((p - 0.18) / 0.52) * Math.PI) : 0;
            const land = p >= 0.7 && p < 0.82 ? Math.sin(((p - 0.7) / 0.12) * Math.PI) : 0;
            const rebound = p >= 0.82 ? Math.sin(((p - 0.82) / 0.18) * Math.PI) : 0;
            hopY += air * 0.55 + rebound * 0.08 - crouch * 0.05;
            squashY += -crouch * 0.14 + air * 0.08 - land * 0.16;
            neckPitch -= air * 0.18;
            elbowWaveBoost += 2.4 * envelope;
            elbowSwing -= air * 0.5;
            hoverSpeedBoost += 1.2 * envelope;
            break;
          }
          case "giggle": {
            // Ticklish wiggle: fast roll shimmy with tiny hops.
            const shake = Math.sin(p * Math.PI * 14);
            bodyRoll += shake * 0.1 * envelope;
            spinY += Math.sin(p * Math.PI * 7) * 0.22 * envelope;
            hopY += Math.abs(Math.sin(p * Math.PI * 7)) * 0.07 * envelope;
            squashY += Math.sin(p * Math.PI * 14) * 0.05 * envelope;
            neckRoll += Math.sin(p * Math.PI * 10) * 0.2 * envelope;
            neckPitch -= 0.1 * envelope;
            elbowFlap += Math.sin(p * Math.PI * 12) * 0.3 * envelope;
            break;
          }
          case "hug": {
            // Warm squeeze: squash and lean in, head tilts happily, slow ring swell.
            squashY -= 0.13 * envelope;
            bodyPitch -= 0.07 * envelope;
            neckRoll += 0.2 * envelope;
            neckPitch += 0.08 * envelope;
            hopY += Math.max(0, Math.sin(p * Math.PI * 2 - Math.PI)) * 0.1;
            elbowSwing += 0.35 * envelope;
            break;
          }
          case "scan": {
            // Look left → right → centre, like sweeping the network.
            neckYaw += Math.sin(p * Math.PI * 2) * 0.42 * envelope;
            neckPitch -= 0.06 * envelope;
            bodyRoll += Math.sin(p * Math.PI * 2) * 0.03 * envelope;
            hopY += Math.sin(p * Math.PI) * 0.03;
            break;
          }
          case "stretch": {
            // Rise tall, hold, settle with a shake.
            const rise = Math.sin(Math.min(1, p * 1.6) * Math.PI * 0.5) * (1 - smoothStep(Math.max(0, (p - 0.6) / 0.4)));
            squashY += rise * 0.1;
            hopY += rise * 0.06;
            neckPitch -= rise * 0.2;
            neckRoll += p > 0.6 ? Math.sin((p - 0.6) * Math.PI * 10) * 0.08 * (1 - p) : 0;
            elbowSwing -= rise * 0.4;
            break;
          }
          case "droop": {
            // Sigh: sink, head down, slow recover.
            const sink = Math.sin(p * Math.PI);
            hopY -= sink * 0.07;
            squashY -= sink * 0.06;
            neckPitch += sink * 0.24;
            neckYaw += Math.sin(p * Math.PI * 2) * 0.08 * sink;
            break;
          }
        }

        if (p >= 1) activeReaction = null;
      }

      if (elbowAction) elbowAction.timeScale = 1 + elbowWaveBoost;
      if (hoverAction) hoverAction.timeScale = 1 + hoverSpeedBoost;
      mixer.update(dt);

      const xzScale = 1 / Math.sqrt(Math.max(0.7, squashY));
      bodyPivot.position.set(0, hopY, 0);
      bodyPivot.rotation.set(bodyPitch, spinY, bodyRoll);
      bodyPivot.scale.set(xzScale, squashY, xzScale);

      if (neck && (neckYaw || neckPitch || neckRoll)) {
        tmpEuler.set(neckPitch, neckYaw, neckRoll, "YXZ");
        tmpQuat.setFromEuler(tmpEuler);
        neck.quaternion.multiply(tmpQuat);
        lastNeckInv.copy(tmpQuat).invert();
      }
      if (elbow && (elbowSwing || elbowFlap)) {
        tmpEuler.set(elbowSwing, 0, elbowFlap, "YXZ");
        tmpQuat.setFromEuler(tmpEuler);
        elbow.quaternion.multiply(tmpQuat);
        lastElbowInv.copy(tmpQuat).invert();
      }

      const breathe = Math.sin(idlePhase * 2.4 * moodPose.pulse) * 0.18 + pressAmount * 0.5;
      const glow = breathe + hoverAmount * 0.55 + reactionGlow;
      applyGlow(glow, Math.min(0.65, hoverAmount * 0.25 + reactionGlow * 0.45));
    },

    dispose() {
      resetAdditive();
      mixer.stopAllAction();
      mixer.uncacheRoot(robot);
      for (const entry of glowEntries) entry.mat.dispose();
    },
  };
}

const GESTURE_NOTES: Record<CompanionGesture, readonly [number, number]> = {
  wave: [523.25, 659.25],
  spin: [587.33, 880.0],
  nod: [440.0, 554.37],
  peek: [493.88, 659.25],
  jump: [659.25, 987.77],
  giggle: [783.99, 1046.5],
  hug: [392.0, 523.25],
  scan: [440.0, 493.88],
  stretch: [349.23, 523.25],
  droop: [392.0, 329.63],
};

let sharedAudioCtx: AudioContext | null = null;

/** Play a soft, opt-in interaction sparkle strictly on user activation. */
export function playCompanionChime(gesture: CompanionGesture): void {
  try {
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    sharedAudioCtx ??= new AudioCtor();
    const ctx = sharedAudioCtx;
    const schedule = () => {
      if (ctx.state !== "running") return;
      const now = ctx.currentTime;
      const [f1, f2] = GESTURE_NOTES[gesture];
      [f1, f2].forEach((freq, i) => {
        const start = now + i * 0.075;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(0.045, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
        osc.connect(gain).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.17);
        osc.onended = () => { osc.disconnect(); gain.disconnect(); };
      });
    };

    if (ctx.state === "running") {
      schedule();
    } else if (ctx.state === "suspended") {
      void ctx.resume().then(schedule).catch(() => {});
    }
  } catch { /* Audio cue is purely enhancement; ignore environments without audio. */ }
}
