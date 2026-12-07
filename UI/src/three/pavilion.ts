/**
 * The space around the live screen in VR: a dark Thai pavilion.
 *
 *   - black-lacquer floor disc with a silver Prajam Yam inlay band and rings
 *   - a ring of tall ventilation-lattice screens (ช่องลม) in muted brass, far away
 *   - nothing moves: no parallax tricks, no animated lights (VR comfort)
 *
 * Unlit materials only (cheap on a standalone headset). It frames the camera
 * feed and gives the eye a stable horizon; it never overlaps the screen.
 * The viewer is at the origin of the `local` reference space (roughly eye height).
 */
import * as THREE from "three";
import { inlayTexture } from "./thaiTextures";

const FLOOR_Y = -2.4;

function floorTexture(): THREE.CanvasTexture {
  return inlayTexture({
    background: (g, S) => {
      const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
      grad.addColorStop(0, "#151515"); grad.addColorStop(0.7, "#0b0b0b"); grad.addColorStop(1, "#050505");
      g.fillStyle = grad; g.fillRect(0, 0, S, S);
    },
    rings: [0.16, 0.30, 0.31, 0.62, 0.64],
  });
}

function latticeTexture(): THREE.CanvasTexture {
  const W = 256, H = 768, c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d")!;
  g.clearRect(0, 0, W, H);
  g.strokeStyle = "rgba(229,175,105,1)"; // muted brass
  g.lineWidth = 3;
  g.strokeRect(6, 6, W - 12, H - 12);
  const cell = 48;
  for (let y = 30; y < H - 40; y += cell) {
    for (let x = 30; x < W - 40; x += cell) {
      g.strokeRect(x + 4, y + 4, cell - 8, cell - 8);
      g.beginPath(); g.moveTo(x + cell / 2, y + 10); g.lineTo(x + cell / 2, y + cell - 10);
      g.moveTo(x + 10, y + cell / 2); g.lineTo(x + cell - 10, y + cell / 2); g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildPavilion(): THREE.Group {
  const group = new THREE.Group();
  group.name = "pavilion";

  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(12, 96),
    // Backdrop only: drawn first and never writes depth, so it can never hide the live screen.
    new THREE.MeshBasicMaterial({ map: floorTexture(), toneMapped: false, depthWrite: false }),
  );
  floor.renderOrder = -2;
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR_Y;
  group.add(floor);

  // Lattice screens: 18 around, a gap left open straight ahead so the live screen has a clear backdrop.
  const tex = latticeTexture();
  const geo = new THREE.PlaneGeometry(2.2, 6.6);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.48, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const R = 11, N = 16;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.4) continue; // keep the front open
    const m = new THREE.Mesh(geo, mat);
    m.position.set(Math.sin(a) * R, FLOOR_Y + 3.3, -Math.cos(a) * R);
    m.lookAt(0, FLOOR_Y + 3.3, 0);
    group.add(m);
  }

  const lacquer = new THREE.MeshBasicMaterial({ color: 0x5c261d });
  const brass = new THREE.MeshBasicMaterial({ color: 0xc49756 });
  const shadow = new THREE.MeshBasicMaterial({ color: 0x2a1511 });
  const column = new THREE.CylinderGeometry(0.16, 0.24, 5.8, 12);
  const collar = new THREE.CylinderGeometry(0.28, 0.28, 0.09, 12);
  const beam = new THREE.BoxGeometry(4.42, 0.14, 0.28);
  const footing = new THREE.CylinderGeometry(0.33, 0.44, 0.24, 8);
  const roof = new THREE.CylinderGeometry(0.55, 11.15, 3.1, N, 1, true);
  const ceiling = new THREE.Mesh(roof, new THREE.MeshBasicMaterial({ color: 0x341916, side: THREE.DoubleSide }));
  ceiling.position.y = FLOOR_Y + 7.36;
  group.add(ceiling);
  const rail = new THREE.TorusGeometry(11, 0.075, 8, 96);
  for (const offset of [5.7, 5.87]) {
    const rim = new THREE.Mesh(rail, brass);
    rim.rotation.x = -Math.PI / 2;
    rim.position.y = FLOOR_Y + offset;
    group.add(rim);
  }

  const pendant = new THREE.Shape();
  pendant.moveTo(0, 0.56);
  pendant.bezierCurveTo(-0.05, 0.23, -0.44, 0.12, -0.35, -0.16);
  pendant.quadraticCurveTo(-0.18, -0.43, 0, -0.51);
  pendant.quadraticCurveTo(0.18, -0.43, 0.35, -0.16);
  pendant.bezierCurveTo(0.44, 0.12, 0.05, 0.23, 0, 0.56);
  const motif = new THREE.ShapeGeometry(pendant);
  const motifMat = new THREE.MeshBasicMaterial({ color: 0xc49254, side: THREE.DoubleSide });
  const innerMat = new THREE.MeshBasicMaterial({ color: 0x59251e, side: THREE.DoubleSide });
  for (let i = 0; i < N; i++) {
    const angle = (i + 0.5) * Math.PI * 2 / N;
    const post = new THREE.Group();
    post.position.set(Math.sin(angle) * R, FLOOR_Y, -Math.cos(angle) * R);
    post.rotation.y = -angle;
    const shaft = new THREE.Mesh(column, lacquer);
    shaft.position.y = 2.95;
    const base = new THREE.Mesh(footing, shadow);
    base.position.y = 0.12;
    post.add(shaft, base);
    for (const y of [0.3, 0.5, 5.55, 5.78]) {
      const band = new THREE.Mesh(collar, brass);
      band.position.y = y;
      post.add(band);
    }
    const lintel = new THREE.Mesh(beam, lacquer);
    lintel.position.set(-2.1, 5.64, 0.35);
    lintel.rotation.y = 0.2;
    const finial = new THREE.Mesh(motif, motifMat);
    finial.position.set(0, 5.38, 0.25);
    const inlay = new THREE.Mesh(motif, innerMat);
    inlay.position.z = 0.01;
    inlay.scale.setScalar(0.68);
    finial.add(inlay);
    post.add(lintel, finial);
    group.add(post);
  }

  // Horizon ring: a thin line at eye level far away, a stable reference for the eye.
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(19.9, 20, 128),
    new THREE.MeshBasicMaterial({ color: 0x3a3a38, side: THREE.DoubleSide, toneMapped: false, depthWrite: false }),
  );
  ring.renderOrder = -1;
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = FLOOR_Y + 0.01;
  group.add(ring);

  return group;
}
