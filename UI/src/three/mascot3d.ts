/**
 * Lom in 3D — the same character as brand/mascot.ts, built from primitives so it
 * costs no asset download and a few hundred triangles per part.
 *
 * Used only in the SIMULATED 360° preview (VR entry), standing to the side.
 * It is never placed in the live view, never over a camera feed, and has no
 * connection to robot state or commands.
 *
 * Built in "sheet units" (the 200 × 240 SVG box ÷ 100, y up), then scaled by `height`.
 */
import * as THREE from "three";

export interface Mascot3D {
  group: THREE.Group;
  /** Advance idle animation. Pass reduced=true to hold still. */
  update(t: number, reduced: boolean): void;
  dispose(): void;
}

function weaveTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#141414"; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = "rgba(233,231,225,0.75)"; g.fillStyle = "rgba(233,231,225,0.9)"; g.lineWidth = 2;
  for (let y = 0; y < 128; y += 32) for (let x = 0; x < 128; x += 32) {
    g.beginPath(); g.moveTo(x + 16, y + 4); g.lineTo(x + 28, y + 16); g.lineTo(x + 16, y + 28); g.lineTo(x + 4, y + 16); g.closePath(); g.stroke();
    g.fillRect(x + 13, y + 13, 6, 6);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 1);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildMascot3D(height = 0.38): Mascot3D {
  const root = new THREE.Group();
  root.name = "lom";
  const body = new THREE.Group();
  root.add(body);

  const ceramic = new THREE.MeshStandardMaterial({ color: 0xf6f6f3, roughness: 0.32, metalness: 0, emissive: 0x2a2a2a, emissiveIntensity: 0.35 });
  const silver = new THREE.MeshStandardMaterial({ color: 0xb4b6b4, roughness: 0.3, metalness: 0.85 });
  const face = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.08, metalness: 0.4 });
  const glow = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const hand = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.4 });
  const scarf = new THREE.MeshStandardMaterial({ map: weaveTexture(), roughness: 0.8, side: THREE.DoubleSide });

  // Feet
  for (const x of [-0.2, 0.2]) {
    const f = new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 12), ceramic);
    f.scale.set(1, 0.6, 1.2);
    f.position.set(x, 0.08, 0.04);
    body.add(f);
  }
  // Torso
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.4, 28, 20), ceramic);
  torso.scale.set(0.97, 1.05, 0.85);
  torso.position.y = 0.58;
  body.add(torso);
  // Prajam Yam emblem: four small silver discs.
  const emblem = new THREE.Group();
  for (const [x, y] of [[0, 0.045], [0, -0.045], [0.045, 0], [-0.045, 0]]) {
    const d = new THREE.Mesh(new THREE.CircleGeometry(0.045, 16), silver);
    d.position.set(x, y, 0);
    emblem.add(d);
  }
  emblem.position.set(0, 0.6, 0.345);
  body.add(emblem);

  // Scarf ring + tail
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.075, 10, 36), scarf);
  band.rotation.x = Math.PI / 2;
  band.scale.set(1, 0.9, 1.2);
  band.position.y = 0.95;
  body.add(band);
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, 0); tailShape.bezierCurveTo(0.25, -0.02, 0.45, -0.12, 0.66, -0.02);
  tailShape.bezierCurveTo(0.58, -0.2, 0.42, -0.3, 0.2, -0.3); tailShape.lineTo(0, -0.14);
  const tail = new THREE.Mesh(new THREE.ShapeGeometry(tailShape, 12), scarf);
  tail.position.set(0.3, 0.92, 0.18);
  tail.rotation.y = -0.5;
  body.add(tail);

  // Head
  const head = new THREE.Group();
  head.position.y = 1.4;
  body.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.52, 32, 24), ceramic);
  skull.scale.set(1.19, 1, 0.92);
  head.add(skull);
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 20, -Math.PI * 0.32, Math.PI * 0.64, Math.PI * 0.3, Math.PI * 0.42), face);
  visor.scale.set(1.16, 1.0, 0.96);
  visor.rotation.y = -Math.PI / 2;
  visor.position.z = 0.02;
  head.add(visor);
  const eyes: THREE.Mesh[] = [];
  for (const x of [-0.2, 0.2]) {
    const e = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.08, 4, 10), glow);
    e.position.set(x, 0.02, 0.475);
    head.add(e);
    eyes.push(e);
  }
  for (const x of [-0.62, 0.62]) {
    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.1, 24), silver);
    pod.rotation.z = Math.PI / 2;
    pod.position.set(x, 0, 0);
    head.add(pod);
  }
  // Kanok fin, extruded from the 2D outline.
  const fin = new THREE.Shape();
  fin.moveTo(-0.04, 0); fin.bezierCurveTo(-0.05, 0.14, 0.04, 0.26, 0.21, 0.34);
  fin.bezierCurveTo(0.15, 0.25, 0.16, 0.18, 0.2, 0.13); fin.bezierCurveTo(0.13, 0.13, 0.08, 0.07, 0.08, 0);
  const finMesh = new THREE.Mesh(new THREE.ExtrudeGeometry(fin, { depth: 0.04, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 10 }), silver);
  finMesh.position.set(-0.02, 0.46, -0.02);
  head.add(finMesh);

  // Arms (right arm waves)
  const arms: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.36, 0.8, 0);
    const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.22, 4, 12), ceramic);
    a.position.set(side * 0.06, -0.18, 0);
    a.rotation.z = side * 0.25;
    const hnd = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), hand);
    hnd.position.set(side * 0.12, -0.38, 0);
    shoulder.add(a, hnd);
    body.add(shoulder);
    arms.push(shoulder);
  }
  const [, right] = arms;

  const s = height / 2.3;
  root.scale.setScalar(s);

  return {
    group: root,
    update(t, reduced) {
      if (reduced) {
        right.rotation.z = 2.1; // hand raised, still
        body.position.y = 0;
        eyes.forEach((e) => (e.scale.y = 1));
        return;
      }
      body.position.y = Math.sin(t * 1.3) * 0.012;
      head.rotation.y = Math.sin(t * 0.35) * 0.12;
      // Wave for ~3 s every 9 s, otherwise rest the hand up.
      const phase = t % 9;
      right.rotation.z = 2.1 + (phase < 3 ? Math.sin(phase * 6) * 0.22 : 0);
      const blink = (t % 5.2) > 5.05;
      eyes.forEach((e) => (e.scale.y = blink ? 0.12 : 1));
    },
    dispose() {
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
      });
      for (const m of [ceramic, silver, face, glow, hand, scarf]) { (m as THREE.MeshStandardMaterial).map?.dispose(); m.dispose(); }
    },
  };
}
