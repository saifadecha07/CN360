import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createCompanionMotion } from "../src/three/companionMotion";

function makeFakeRobot() {
  const root = new THREE.Group();
  const hoverCarriage = new THREE.Group();
  hoverCarriage.name = "Hover carriage";

  const neck = new THREE.Group();
  neck.name = "Neck gimbal";
  const ringMat = new THREE.MeshStandardMaterial({ color: 0x104030, emissive: 0x058060, emissiveIntensity: 1 });
  const statusLight = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), ringMat);
  statusLight.name = "Status light";
  neck.add(statusLight);

  const elbow = new THREE.Group();
  elbow.name = "Greeting elbow";

  hoverCarriage.add(neck, elbow);
  root.add(hoverCarriage);

  const clips = [
    new THREE.AnimationClip("Hover carriage", 1, [
      new THREE.VectorKeyframeTrack("Hover carriage.position", [0, 1], [0, 0.44, 0, 0, 0.44, 0]),
    ]),
    new THREE.AnimationClip("Neck gimbal", 1, [
      new THREE.QuaternionKeyframeTrack("Neck gimbal.quaternion", [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
    ]),
    new THREE.AnimationClip("Greeting elbow", 1, [
      new THREE.QuaternionKeyframeTrack("Greeting elbow.quaternion", [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
    ]),
  ];

  return { root, neck, elbow, statusLight, ringMat, clips };
}

describe("CompanionMotion", () => {
  it("cycles gestures, completes 360 spin back to zero yaw, and clamps urgent moods", () => {
    const { root, statusLight, ringMat, clips } = makeFakeRobot();
    const motion = createCompanionMotion(root, clips);

    expect(motion.isReacting).toBe(false);
    expect(motion.resolveMood("thinking")).toBe("thinking");

    const r1 = motion.trigger();
    expect(r1.gesture).toBe("wave");
    expect(motion.isReacting).toBe(true);
    expect(motion.resolveMood("thinking")).toBe("happy");
    // Urgent safety/error moods always win over playful reactions.
    expect(motion.resolveMood("alert")).toBe("alert");
    expect(motion.resolveMood("concerned")).toBe("concerned");

    // Material on Status light is cloned so shared material is not mutated.
    expect(statusLight.material).not.toBe(ringMat);

    // Trigger spin explicitly and step past its duration (1.35s).
    const spin = motion.trigger("spin");
    expect(spin.gesture).toBe("spin");
    const pivot = root.getObjectByName("companion-motion-pivot")!;
    expect(pivot).toBeTruthy();

    // Step across ~0.64s using frame-sized increments (update clamps dt <= 0.1s).
    for (let i = 0; i < 8; i++) motion.update(0.08, false);
    expect(pivot.position.y).toBeGreaterThan(0.2);
    expect(Math.abs(pivot.rotation.y)).toBeGreaterThan(1.0);

    for (let i = 0; i < 12; i++) motion.update(0.08, false);
    expect(motion.isReacting).toBe(false);
    expect(pivot.rotation.y).toBeCloseTo(0, 2);

    motion.dispose();
  });

  it("never exposes pointer look-follow and hover does not turn the body", () => {
    const { root, clips } = makeFakeRobot();
    const motion = createCompanionMotion(root, clips);
    const pivot = root.getObjectByName("companion-motion-pivot")!;
    expect("setLookTarget" in motion).toBe(false);
    motion.setHovered(true);
    for (let i = 0; i < 20; i++) motion.update(0.05, false);
    expect(pivot.rotation.y).toBe(0);
    expect(pivot.position.y).toBeGreaterThan(0.02); // gentle lift instead
    motion.dispose();
  });

  it("plays special gestures, ambient cues without mood flash, and returns to rest", () => {
    const { root, neck, clips } = makeFakeRobot();
    const motion = createCompanionMotion(root, clips);
    const pivot = root.getObjectByName("companion-motion-pivot")!;

    expect(motion.trigger("jump").caption).toContain("เจอหุ่นยนต์");
    for (let i = 0; i < 6; i++) motion.update(0.1, false);
    expect(pivot.position.y).toBeGreaterThan(0.3);
    for (let i = 0; i < 10; i++) motion.update(0.1, false);
    expect(motion.isReacting).toBe(false);

    expect(motion.trigger("giggle").mood).toBe("happy");
    for (let i = 0; i < 16; i++) motion.update(0.1, false);
    expect(pivot.rotation.y).toBeCloseTo(0, 2);

    // Ambient cue: scan sweeps the head but leaves the face mood alone.
    for (let i = 0; i < 30; i++) motion.update(0.1, false); // let mood hold expire
    motion.cue("scan");
    expect(motion.resolveMood("thinking")).toBe("thinking");
    for (let i = 0; i < 5; i++) motion.update(0.1, false);
    expect(Math.abs(neck.quaternion.y)).toBeGreaterThan(0.05);
    motion.dispose();
  });

  it("long-press squashes the body and idles into self-driven gestures", () => {
    const { root, clips } = makeFakeRobot();
    const motion = createCompanionMotion(root, clips);
    const pivot = root.getObjectByName("companion-motion-pivot")!;
    motion.setPressed(true);
    for (let i = 0; i < 10; i++) motion.update(0.05, false);
    expect(pivot.scale.y).toBeLessThan(0.93);
    motion.setPressed(false);

    motion.setAmbientMood("curious");
    expect(motion.isReacting).toBe(false);
    for (let i = 0; i < 75; i++) motion.update(0.1, false); // > first idle threshold
    expect(motion.isReacting).toBe(true);
    motion.dispose();
  });

  it("keeps body motionless when reducedMotion is enabled while allowing mood reactions", () => {
    const { root, clips } = makeFakeRobot();
    const motion = createCompanionMotion(root, clips);
    const pivot = root.getObjectByName("companion-motion-pivot")!;

    motion.trigger("spin");
    motion.update(0.3, true);
    expect(pivot.position.y).toBe(0);
    expect(pivot.rotation.y).toBe(0);
    expect(pivot.scale.y).toBe(1);
    expect(motion.resolveMood("thinking")).toBe("curious");

    motion.dispose();
  });
});
