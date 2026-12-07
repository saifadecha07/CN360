import { describe, it, expect, beforeEach } from "vitest";
import { Store } from "../src/app/store";
import { RobotLink } from "../src/services/transport";
import { CommandLoop } from "../src/services/commandLoop";
import { FakeWebSocket } from "./fakes";

describe("CommandLoop", () => {
  let store: Store, link: RobotLink, loop: CommandLoop, ws: FakeWebSocket;
  beforeEach(() => {
    FakeWebSocket.instances = [];
    store = new Store();
    link = new RobotLink(store, "ws://x/ws", FakeWebSocket as unknown as new (u: string) => WebSocket);
    loop = new CommandLoop(store, link);
    link.start();
    ws = FakeWebSocket.last();
  });
  const types = () => ws.sent.map((l) => l.split(",")[0]);

  it("turns to a held heading, stops there, and turns back when the target returns to zero", () => {
    ws.open();
    store.patch("control", { headLink: true, head: { yaw: 90, pitch: 5, roll: 0 } });
    loop.tick(0);
    expect(types()).toEqual(["HEAD", "DRIVE"]);
    expect(ws.sent.at(-1)).toMatch(/^DRIVE,\d+,0\.00,0\.80,1$/);
    for (let t = 50; t <= 3000; t += 50) loop.tick(t);
    expect(ws.sent.at(-1)).toMatch(/^DRIVE,\d+,0\.00,0\.00,1$/);

    store.patch("control", { head: { yaw: 0, pitch: 5, roll: 0 } });
    loop.tick(3050);
    expect(ws.sent.at(-1)).toMatch(/^DRIVE,\d+,0\.00,-0\.80,1$/);
  });

  it("can follow a complete turn and stops while the 360 degree target is held", () => {
    ws.open();
    store.patch("control", { headLink: true, head: { yaw: 360, pitch: 20, roll: 0 } });
    for (let t = 0; t <= 4000; t += 50) loop.tick(t);
    expect(ws.sent.at(-1)).toMatch(/^DRIVE,\d+,0\.00,0\.80,1$/);
    for (let t = 4050; t <= 8000; t += 50) loop.tick(t);
    expect(ws.sent.at(-1)).toMatch(/^DRIVE,\d+,0\.00,0\.00,1$/);
  });

  it("suppresses head commands and uses only manual steering while driving", () => {
    ws.open();
    store.patch("control", {
      headLink: true, driveArmed: true,
      head: { yaw: -45, pitch: 20, roll: 0 },
      drive: { linear: 1, angular: 0, strafe: 0 },
    });
    loop.tick(0);
    expect(types()).toEqual(["DRIVE"]);
    expect(ws.sent[0]).toMatch(/^DRIVE,\d+,1\.00,0\.00,1$/);
    store.patch("control", { drive: { linear: 0, angular: 0.65 } });
    loop.tick(50);
    expect(ws.sent.at(-1)).toMatch(/^DRIVE,\d+,0\.00,0\.65,1$/);

    loop.disarm(false);
    expect(store.state.control.headLink).toBe(true);
    loop.tick(100);
    expect(ws.sent.at(-2)).toMatch(/^HEAD,\d+,0\.0,20\.0,0\.0$/);
    expect(ws.sent.at(-1)).toMatch(/^DRIVE,\d+,0\.00,0\.00,1$/);
  });

  it("STOP disables linked base turning and sends zero immediately", () => {
    ws.open();
    store.patch("control", { headLink: true, head: { yaw: 45, pitch: 0, roll: 0 } });
    loop.tick(0);
    loop.disarm();
    expect(store.state.control.headLink).toBe(false);
    expect(ws.sent.at(-1)).toMatch(/^DRIVE,\d+,0\.00,0\.00,1$/);
    const count = ws.sent.length;
    loop.tick(50);
    expect(ws.sent.length).toBe(count);
  });

  it("sends nothing while disconnected", () => {
    store.patch("control", { headLink: true, driveArmed: true });
    loop.tick(0);
    expect(ws.sent).toEqual([]);
  });

  it("sends nothing by default when connected (no head link, not armed, lights untouched)", () => {
    ws.open();
    loop.tick(0); loop.tick(2000);
    expect(ws.sent).toEqual([]);
  });

  it("sends HEAD only while head link is on", () => {
    ws.open();
    store.patch("control", { headLink: true, head: { yaw: 10, pitch: 5, roll: 0 } });
    loop.tick(0);
    expect(ws.sent[0]).toMatch(/^HEAD,1,0\.0,5\.0,0\.0$/);
  });

  it("sends DRIVE every tick while armed and a zero DRIVE on disarm", () => {
    ws.open();
    store.patch("control", { driveArmed: true, drive: { linear: 0.4, angular: 0 } });
    loop.tick(0); loop.tick(50);
    expect(types()).toEqual(["DRIVE", "DRIVE"]);
    store.patch("control", { driveArmed: false });
    loop.tick(100);
    expect(ws.sent.at(-1)).toMatch(/^DRIVE,\d+,0\.00,0\.00,1$/);
    loop.tick(150);
    expect(ws.sent).toHaveLength(3); // nothing further — robot failsafe holds it stopped
  });

  it("sends LIGHT on change, then refreshes every second", () => {
    ws.open();
    store.patch("control", { lightOn: true, lightLevel: 60 });
    loop.tick(0);
    expect(ws.sent).toEqual(["LIGHT,1,60"]);
    loop.tick(500);
    expect(ws.sent).toHaveLength(1);
    loop.tick(1000);
    expect(ws.sent.at(-1)).toBe("LIGHT,2,60");
    store.patch("control", { lightOn: false });
    loop.tick(1100);
    expect(ws.sent.at(-1)).toBe("LIGHT,3,0");
  });

  it("uses one monotonically increasing seq across message types", () => {
    ws.open();
    store.patch("control", { headLink: true, lightOn: true });
    loop.tick(0);
    expect(ws.sent.map((l) => Number(l.split(",")[1]))).toEqual([1, 2, 3]);
    expect(store.state.telemetry.sentSeq).toBe(3);
  });
});
