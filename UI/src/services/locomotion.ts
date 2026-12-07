/** Stick shaping with a 0.15 deadzone and an exponential curve. */
export const DEADZONE = 0.15;
export const EXPO = 1.6;

export function shapeAxis(v: number, dz = DEADZONE, expo = EXPO): number {
  if (!Number.isFinite(v)) return 0;
  const a = Math.abs(v);
  if (a <= dz) return 0;
  const n = Math.min(1, (a - dz) / (1 - dz));
  return Math.sign(v) * n ** expo;
}

/** Thumbstick (x right +, y forward −) → protocol linear/angular. */
export function stickToDrive(x: number, y: number): { linear: number; angular: number } {
  return { linear: shapeAxis(-y), angular: shapeAxis(x) };
}

/** Mecanum layout (matches the RoverC's own page: WASD move/slide, Q/E rotate):
 *  left stick y → forward/back, left stick x → slide, right stick x → rotate. */
export function sticksToMecanum(
  left: { x: number; y: number },
  right: { x: number; y: number },
): { linear: number; angular: number; strafe: number } {
  return { linear: shapeAxis(-left.y), strafe: shapeAxis(left.x), angular: shapeAxis(right.x) };
}

/** The subset of the WebXR / Gamepad API that the thumbstick reader needs. */
export interface GamepadLike {
  axes: ArrayLike<number>;
  buttons?: ArrayLike<{ pressed?: boolean; value?: number }>;
  id?: string;
  mapping?: string;
}

export interface StickReading {
  x: number;
  y: number;
  /** Which pair of axes supplied the value. Runtimes disagree on this. */
  source: "stick" | "touchpad" | "none";
}

const finite = (v: number | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

/**
 * Read a WebXR/standard-gamepad thumbstick.
 *
 * `xr-standard` puts the thumbstick in axes[2..3]; several runtimes (including
 * some PICO browser builds) also expose it in axes[0..1] or only there. Pick the
 * pair that is actually being moved instead of assuming one layout.
 */
export function readThumbstick(gp: GamepadLike): StickReading {
  const pairs: Array<{ x: number; y: number; source: StickReading["source"] }> = [];
  if (gp.axes.length >= 2) pairs.push({ x: 0, y: 1, source: "touchpad" });
  if (gp.axes.length >= 4) pairs.push({ x: 2, y: 3, source: "stick" });

  let best: StickReading = { x: 0, y: 0, source: "none" };
  let bestMag = 0;
  for (const p of pairs) {
    const x = clamp1(finite(gp.axes[p.x]));
    const y = clamp1(finite(gp.axes[p.y]));
    const mag = Math.hypot(x, y);
    // Strictly greater: a tie keeps the later pair (the xr-standard stick).
    if (mag > bestMag + 0.01) { best = { x, y, source: p.source }; bestMag = mag; }
  }
  // A centred stick is still a present stick: report the layout so the HUD can
  // say "controller detected" instead of "not detected".
  if (bestMag === 0 && pairs.length) {
    const p = pairs[pairs.length - 1];
    return { x: 0, y: 0, source: p.source };
  }
  return best;
}

/** A grip is pressed on some runtimes even when `.pressed` is false but `.value` > 0. */
export function buttonPressed(gp: GamepadLike, index: number): boolean {
  const b = gp.buttons?.[index];
  return !!b && (b.pressed === true || finite(b.value) > 0.5);
}


/** Convert a three.js viewer orientation to protocol degrees.
 *  Protocol follows the Unity prototype: yaw + = turn right, pitch + = look down. */
export function quatToHead(q: { x: number; y: number; z: number; w: number }): { yaw: number; pitch: number; roll: number } {
  const { x, y, z, w } = q;
  // Euler YXZ decomposition (yaw about Y, then pitch about X, then roll about Z).
  const m11 = 1 - 2 * (y * y + z * z), m13 = 2 * (x * z + y * w);
  const m21 = 2 * (x * y + z * w), m22 = 1 - 2 * (x * x + z * z);
  const m23 = 2 * (y * z - x * w), m33 = 1 - 2 * (x * x + y * y);
  const ex = Math.asin(Math.max(-1, Math.min(1, -m23)));
  let ey: number, ez: number;
  if (Math.abs(m23) < 0.9999999) { ey = Math.atan2(m13, m33); ez = Math.atan2(m21, m22); }
  else { ey = Math.atan2(-(2 * (x * z - y * w)), m11); ez = 0; }
  const deg = 180 / Math.PI;
  return { yaw: -ey * deg, pitch: -ex * deg, roll: -ez * deg };
}
