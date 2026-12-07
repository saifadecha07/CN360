import { describe, it, expect } from "vitest";
import * as THREE from "three";
import { buttonPressed, readThumbstick, shapeAxis, stickToDrive, sticksToMecanum, quatToHead } from "../src/services/locomotion";

describe("stick shaping", () => {
  it("applies a 0.15 deadzone", () => {
    expect(shapeAxis(0.1)).toBe(0);
    expect(shapeAxis(-0.15)).toBe(0);
  });
  it("reaches full scale and keeps sign", () => {
    expect(shapeAxis(1)).toBe(1);
    expect(shapeAxis(-1)).toBe(-1);
    expect(shapeAxis(0.6)).toBeGreaterThan(0);
    expect(shapeAxis(0.6)).toBeLessThan(0.6); // expo softens mid-range
  });
  it("maps thumbstick forward (y = -1) to positive linear", () => {
    expect(stickToDrive(0, -1)).toEqual({ linear: 1, angular: 0 });
    expect(stickToDrive(1, 0).angular).toBe(1);
  });
});

describe("head pose → protocol degrees (yaw + right, pitch + down)", () => {  const q = (x: number, y: number, z: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, "YXZ"));
  const D = Math.PI / 180;
  it("turning right gives positive yaw", () => {
    const h = quatToHead(q(0, -30 * D, 0));
    expect(h.yaw).toBeCloseTo(30, 4);
    expect(h.pitch).toBeCloseTo(0, 4);
  });
  it("looking down gives positive pitch", () => {
    expect(quatToHead(q(-20 * D, 0, 0)).pitch).toBeCloseTo(20, 4);
  });
  it("matches three.js YXZ decomposition for combined rotations", () => {
    const e = new THREE.Euler(0.3, -1.1, 0.2, "YXZ");
    const h = quatToHead(new THREE.Quaternion().setFromEuler(e));
    expect(h.yaw).toBeCloseTo(1.1 / D, 3);
    expect(h.pitch).toBeCloseTo(-0.3 / D, 3);
    expect(h.roll).toBeCloseTo(-0.2 / D, 3);
  });
});

describe("mecanum sticks", () => {
  it("left stick moves and slides, right stick x rotates", () => {
    expect(sticksToMecanum({ x: 0, y: -1 }, { x: 0, y: 0 })).toEqual({ linear: 1, strafe: 0, angular: 0 });
    expect(sticksToMecanum({ x: -1, y: 0 }, { x: 0, y: 0 })).toEqual({ linear: 0, strafe: -1, angular: 0 });
    expect(sticksToMecanum({ x: 0, y: 0 }, { x: 1, y: 0.9 })).toEqual({ linear: 0, strafe: 0, angular: 1 });
  });
});

describe("WebXR thumbstick layouts", () => {
  it("reads the xr-standard stick in axes[2..3]", () => {
    expect(readThumbstick({ axes: [0, 0, 0.8, -0.4] })).toEqual({ x: 0.8, y: -0.4, source: "stick" });
  });

  it("falls back to axes[0..1] when that is all a runtime exposes", () => {
    expect(readThumbstick({ axes: [0.5, -0.5] })).toEqual({ x: 0.5, y: -0.5, source: "touchpad" });
  });

  it("picks whichever pair is actually being moved", () => {
    expect(readThumbstick({ axes: [0.1, 0.1, 0.9, 0.2] })).toEqual({ x: 0.9, y: 0.2, source: "stick" });
    expect(readThumbstick({ axes: [0.9, 0.2, 0, 0] })).toEqual({ x: 0.9, y: 0.2, source: "touchpad" });
  });

  it("returns a neutral reading for missing or non-finite axes", () => {
    expect(readThumbstick({ axes: [] })).toEqual({ x: 0, y: 0, source: "none" });
    // Centred is still present: the layout is reported so the HUD can say so.
    expect(readThumbstick({ axes: [NaN, Infinity, 0, 0] })).toEqual({ x: 0, y: 0, source: "stick" });
  });

  it("clamps out-of-range axes", () => {
    expect(readThumbstick({ axes: [0, 0, 4, -4] })).toEqual({ x: 1, y: -1, source: "stick" });
  });

  it("accepts value-only grip buttons", () => {
    expect(buttonPressed({ axes: [], buttons: [{ pressed: false, value: 0.9 }] }, 0)).toBe(true);
    expect(buttonPressed({ axes: [], buttons: [{ pressed: false, value: 0.1 }] }, 0)).toBe(false);
    expect(buttonPressed({ axes: [] }, 1)).toBe(false);
  });
});
