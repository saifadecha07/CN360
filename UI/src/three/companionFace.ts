import * as THREE from "three";
import type { Mood } from "../cockpit/companionAdvice";

// Each glyph shares the amber pixel pitch of the Blender display.
const expressions = {
  curious: ["011100001110", "100010010001", "000010010001", "000000001110", "", "000001110000"],
  focused: ["100000000001", "011110011110", "000000000000", "", "000011110000"],
  thinking: ["011110001100", "000000001100", "", "", "000000001110"],
  concerned: ["000100001000", "011000000110", "100000000001", "", "000011110000", "000100001000"],
  alert: ["110110011011", "011100001110", "110110011011", "", "000001100000", "000010010000", "000001100000"],
};

export function companionFace(robot: THREE.Object3D) {
  let display: THREE.Object3D | undefined;
  robot.traverse(part => {
    if (part.userData.name === "Display / addressable pixel matrix") display = part;
  });
  const mask = new THREE.InstancedMesh(new THREE.PlaneGeometry(.083, .083),
    new THREE.MeshBasicMaterial({ color: 0xf6c16a, toneMapped: false }), 100);
  mask.frustumCulled = false;
  mask.visible = false;
  display?.add(mask);
  const original = display?.children.filter(child => child !== mask) ?? [];
  let current: Mood = "happy";
  return (mood: Mood) => {
    if (current === mood) return;
    current = mood;
    for (const part of original) part.visible = mood === "happy";
    mask.visible = mood !== "happy";
    if (mood === "happy") return;
    const rows = expressions[mood];
    let count = 0;
    rows.forEach((row, y) => [...row].forEach((pixel, x) => {
      if (pixel === "1") mask.setMatrixAt(count++, new THREE.Matrix4().makeTranslation(
        (x - 5.5) * .105, 2.47 + ((rows.length - 1) / 2 - y) * .095, .777));
    }));
    mask.count = count;
    mask.instanceMatrix.needsUpdate = true;
  };
}
