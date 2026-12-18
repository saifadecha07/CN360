import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { evaluateDirectTouch, SpatialInteraction, type InteractionMethod } from "../src/cockpit/xrInteraction";
import type { InteractiveTarget } from "../src/cockpit/cockpitRoom";

function makeFakeXrRenderer() {
  const controllers = [new THREE.Group(), new THREE.Group()];
  const grips = [new THREE.Group(), new THREE.Group()];
  return {
    xr: {
      getController: (i: number) => controllers[i] as unknown as THREE.XRTargetRaySpace,
      getControllerGrip: (i: number) => grips[i] as unknown as THREE.XRGripSpace,
    },
    controllers,
    grips,
  };
}

describe("evaluateDirectTouch", () => {
  const box = new THREE.Box3(new THREE.Vector3(-0.05, -0.02, -0.04), new THREE.Vector3(0.05, 0.02, 0.04));

  it("detects far, proximity hover, direct press, and hysteresis release", () => {
    expect(evaluateDirectTouch(new THREE.Vector3(0, 0.12, 0), box, false)).toEqual({
      hovered: false,
      pressed: false,
    });
    expect(evaluateDirectTouch(new THREE.Vector3(0, 0.05, 0), box, false)).toEqual({
      hovered: true,
      pressed: false,
    });
    expect(evaluateDirectTouch(new THREE.Vector3(0, 0.025, 0), box, false)).toEqual({
      hovered: true,
      pressed: true,
    });
    // Still within pressMargin + hysteresis (0.014 + 0.012 = 0.026 above box.max.y = 0.02 -> y <= 0.046)
    expect(evaluateDirectTouch(new THREE.Vector3(0, 0.04, 0), box, true)).toEqual({
      hovered: true,
      pressed: true,
    });
    // Past hysteresis releases press cleanly
    expect(evaluateDirectTouch(new THREE.Vector3(0, 0.05, 0), box, true)).toEqual({
      hovered: true,
      pressed: false,
    });
  });
});

describe("SpatialInteraction (Ray + Direct Interaction)", () => {
  it("supports both Ray trigger selection and Direct proximity press on a harmless test target", () => {
    const scene = new THREE.Scene();
    const fakeXr = makeFakeXrRenderer();

    const buttonMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.03, 0.08),
      new THREE.MeshBasicMaterial(),
    );
    buttonMesh.position.set(0, -0.46, -0.52);
    buttonMesh.geometry.computeBoundingBox();
    scene.add(buttonMesh);
    buttonMesh.updateMatrixWorld(true);

    const visualSpy = vi.fn();
    const target: InteractiveTarget = {
      id: "vr-test",
      mesh: buttonMesh,
      directInteractive: true,
      touchPadding: 0.014,
      onVisualState: visualSpy,
    };
    buttonMesh.userData.cockpitAction = "vr-test";

    const actions: Array<{ id: string; method?: InteractionMethod }> = [];
    const spatial = new SpatialInteraction(
      scene,
      fakeXr as unknown as THREE.WebGLRenderer,
      [target],
      {
        onAction: (id, method) => actions.push({ id, method }),
        onHoldStart: vi.fn(),
        onHoldEnd: vi.fn(),
        onXRDrive: vi.fn(),
        onToggleMode: vi.fn(),
        onEmergencyStop: vi.fn(),
        onToggleLight: vi.fn(),
        onRecenter: vi.fn(),
      },
    );

    const leftSource = {
      handedness: "left",
      gamepad: {
        axes: [0, 0, 0, 0],
        buttons: [
          { pressed: false, value: 0 }, // trigger
          { pressed: false, value: 0 }, // grip
          { pressed: false, value: 0 },
          { pressed: false, value: 0 },
          { pressed: false, value: 0 }, // X
          { pressed: false, value: 0 }, // Y
        ],
      },
    } as unknown as XRInputSource;

    const rightSource = {
      handedness: "right",
      gamepad: {
        axes: [0, 0, 0, 0],
        buttons: [
          { pressed: false, value: 0 },
          { pressed: false, value: 0 },
          { pressed: false, value: 0 },
          { pressed: false, value: 0 },
          { pressed: false, value: 0 },
          { pressed: false, value: 0 },
        ],
      },
    } as unknown as XRInputSource;

    fakeXr.controllers[0].dispatchEvent({ type: "connected", data: leftSource } as never);
    fakeXr.controllers[1].dispatchEvent({ type: "connected", data: rightSource } as never);

    const session = { inputSources: [leftSource, rightSource] } as unknown as XRSession;

    // 1) Ray interaction: aim right ray (-Z axis) straight at buttonMesh from (0, 0, 0)
    fakeXr.controllers[1].position.set(0, 0, 0);
    fakeXr.controllers[1].quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(0, -0.46, -0.52).normalize(),
    );
    fakeXr.grips[1].position.set(0.2, -0.2, -0.2);

    // Frame 1: trigger released (clears triggerReleaseRequired) + ray hover
    spatial.updateXR(session);
    expect(spatial.diag.connectedHands).toEqual(["left", "right"]);
    expect(spatial.activeHoverId).toBe("vr-test");
    expect(visualSpy).toHaveBeenLastCalledWith(true, false);

    // Frame 2: trigger pressed while pointing -> fires ray action once
    (rightSource.gamepad!.buttons[0] as { pressed: boolean; value: number }).pressed = true;
    (rightSource.gamepad!.buttons[0] as { pressed: boolean; value: number }).value = 1;
    spatial.updateXR(session);
    expect(actions).toEqual([{ id: "vr-test", method: "ray" }]);
    expect(visualSpy).toHaveBeenLastCalledWith(true, true);

    // Frame 3: release trigger and aim ray away
    (rightSource.gamepad!.buttons[0] as { pressed: boolean; value: number }).pressed = false;
    (rightSource.gamepad!.buttons[0] as { pressed: boolean; value: number }).value = 0;
    fakeXr.controllers[1].quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(0, 1, -1).normalize(),
    );
    spatial.updateXR(session);
    expect(spatial.activeHoverId).toBeNull();

    // 2) Direct interaction: move left controller tip close to button (hover), then press button
    // tipAnchor is at (0, 0.006, -0.062) in gripSpace; place grip so tip sits 3 cm above button top
    fakeXr.grips[0].position.set(0, -0.425, -0.52 + 0.062);
    spatial.updateXR(session);
    expect(spatial.diag.directHoveredId).toBe("vr-test");
    expect(spatial.diag.directPressedId).toBeNull();
    expect(visualSpy).toHaveBeenLastCalledWith(true, false);

    // Push tip onto button cap -> fires direct action once
    fakeXr.grips[0].position.set(0, -0.452, -0.52 + 0.062);
    spatial.updateXR(session);
    expect(spatial.diag.directPressedId).toBe("vr-test");
    expect(actions).toEqual([
      { id: "vr-test", method: "ray" },
      { id: "vr-test", method: "direct" },
    ]);
    expect(visualSpy).toHaveBeenLastCalledWith(true, true);

    // Staying pressed on next frame must NOT re-trigger
    spatial.updateXR(session);
    expect(actions).toHaveLength(2);

    // Pulling back releases cleanly
    fakeXr.grips[0].position.set(0, -0.35, -0.4);
    spatial.updateXR(session);
    expect(spatial.diag.directPressedId).toBeNull();
    expect(spatial.diag.directHoveredId).toBeNull();

    spatial.dispose();
  });
});
