/**
 * Integration tests for tools/veil-bridge.mjs.
 * A real bridge process, a fake RoverC TCP client, and a real WebSocket client.
 * No hardware, no browser.
 */
import { afterEach, describe, expect, it } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, connect, type AddressInfo, type Socket } from "node:net";
import { resolve } from "node:path";
import { WebSocket } from "ws";

const BRIDGE = resolve(process.cwd(), "tools/veil-bridge.mjs");
const children = new Set<ChildProcess>();
const sockets = new Set<{ close?: () => void; destroy?: () => void }>();

afterEach(async () => {
  for (const s of sockets) {
    try { s.close?.(); } catch { /* already closed */ }
    try { s.destroy?.(); } catch { /* already closed */ }
  }
  sockets.clear();
  for (const p of children) { try { p.kill("SIGKILL"); } catch { /* already gone */ } }
  children.clear();
  await new Promise((r) => setTimeout(r, 100));
});

function freePort(): Promise<number> {
  return new Promise((ok, bad) => {
    const srv = createServer();
    srv.on("error", bad);
    srv.listen(0, "127.0.0.1", () => {
      const port = (srv.address() as AddressInfo).port;
      srv.close(() => ok(port));
    });
  });
}

function startBridge(args: string[], env: Record<string, string> = {}) {
  const proc = spawn(process.execPath, [BRIDGE, ...args], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, VEIL_BRIDGE_TOKEN: "", VEIL_ROVER_TOKEN: "", ...env },
  });
  children.add(proc);
  let output = "";
  proc.stdout.on("data", (d) => { output += String(d); });
  proc.stderr.on("data", (d) => { output += String(d); });
  return {
    proc,
    output: () => output,
    async waitFor(re: RegExp, timeout = 5000): Promise<void> {
      const start = Date.now();
      while (Date.now() - start < timeout) {
        if (re.test(output)) return;
        if (proc.exitCode !== null) throw new Error(`bridge exited ${proc.exitCode}: ${output}`);
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error(`timeout waiting for ${re}; output: ${output}`);
    },
  };
}

function browser(url: string): WebSocket {
  const ws = new WebSocket(url);
  sockets.add(ws);
  return ws;
}

/** Resolve the HTTP status of a WebSocket handshake without throwing on 401. */
function handshake(url: string, options?: { headers?: Record<string, string> }): Promise<number> {
  const ws = options ? new WebSocket(url, options) : new WebSocket(url);
  sockets.add(ws);
  return new Promise((ok) => {
    ws.once("open", () => ok(101));
    ws.once("unexpected-response", (_req, res) => ok(res.statusCode ?? 0));
    ws.once("error", () => ok(0));
  });
}

function inbox(ws: WebSocket) {
  const lines: string[] = [];
  ws.on("message", (d) => lines.push(String(d)));
  return async (re: RegExp, timeout = 3000): Promise<string> => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const i = lines.findIndex((l) => re.test(l));
      if (i >= 0) return lines.splice(i, 1)[0];
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`timeout waiting for ${re}; saw ${JSON.stringify(lines)}`);
  };
}

function roverClient(port: number): Promise<{ socket: Socket; next: (re: RegExp, timeout?: number) => Promise<string> }> {
  const socket = connect(port, "127.0.0.1");
  sockets.add(socket);
  let buf = "";
  let lines: string[] = [];
  socket.setEncoding("utf8");
  socket.on("data", (d) => {
    buf += d;
    const parts = buf.split("\n");
    buf = parts.pop() ?? "";
    lines = lines.concat(parts.filter(Boolean));
  });
  return new Promise((ok, bad) => {
    socket.once("connect", () => ok({
      socket,
      async next(re: RegExp, timeout = 3000) {
        const start = Date.now();
        while (Date.now() - start < timeout) {
          const i = lines.findIndex((l) => re.test(l));
          if (i >= 0) return lines.splice(i, 1)[0];
          await new Promise((r) => setTimeout(r, 20));
        }
        throw new Error(`timeout waiting for ${re}; saw ${JSON.stringify(lines)}`);
      },
    }));
    socket.once("error", bad);
  });
}

async function openBrowser(url: string): Promise<{
  ws: WebSocket;
  next: (re: RegExp, timeout?: number) => Promise<string>;
  closed: Promise<{ code: number; reason: string }>;
}> {
  const ws = browser(url);
  const next = inbox(ws);
  const closed = new Promise<{ code: number; reason: string }>((ok) => {
    ws.once("close", (code, reason) => ok({ code, reason: String(reason) }));
  });
  await new Promise<void>((ok, bad) => {
    ws.once("open", () => ok());
    ws.once("error", bad);
  });
  return { ws, next, closed };
}

describe("RoverC bridge", () => {
  it("refuses an operator when no rover is attached", async () => {
    const port = await freePort();
    const roverPort = await freePort();
    const bridge = startBridge(["--port", String(port), "--rover-port", String(roverPort), "--no-ui"]);
    await bridge.waitFor(/waiting for RoverC/);

    const { closed } = await openBrowser(`ws://127.0.0.1:${port}/ws`);
    const close = await closed;
    expect(close.code).toBe(1013);
    expect(close.reason).toContain("RoverC not connected");
  });

  it("relays commands to the rover and STATUS back to the operator", async () => {
    const port = await freePort();
    const roverPort = await freePort();
    const bridge = startBridge(["--port", String(port), "--rover-port", String(roverPort), "--no-ui"]);
    await bridge.waitFor(/waiting for RoverC/);

    const rover = await roverClient(roverPort);
    await bridge.waitFor(/RoverC connected/);
    rover.socket.write("HELLO,1,hardware,test-rover/9\n");

    const { ws, next } = await openBrowser(`ws://127.0.0.1:${port}/ws`);
    expect(await next(/^HELLO,/)).toBe("HELLO,1,hardware,roverc-bridge/1.0");

    ws.send("DRIVE,7,0.50,-0.20,2");
    expect(await rover.next(/^DRIVE,/)).toBe("DRIVE,7,0.50,-0.20,2");

    rover.socket.write("STATUS,2,8.10,7\n");
    expect(await next(/^STATUS,/)).toBe("STATUS,2,8.10,7");

    ws.send("HEAD,8,10.0,5.0,0.0");
    expect(await rover.next(/^HEAD,/)).toBe("HEAD,8,10.0,5.0,0.0");

    // Protocol v1 additions: optional strafe on DRIVE, single-level LIGHT.
    ws.send("DRIVE,9,0.00,0.00,1,-0.50");
    expect(await rover.next(/^DRIVE,9,/)).toBe("DRIVE,9,0.00,0.00,1,-0.50");
    ws.send("LIGHT,10,60");
    expect(await rover.next(/^LIGHT,/)).toBe("LIGHT,10,60");
  });

  it("drops malformed commands instead of forwarding them", async () => {
    const port = await freePort();
    const roverPort = await freePort();
    const bridge = startBridge(["--port", String(port), "--rover-port", String(roverPort), "--no-ui"]);
    await bridge.waitFor(/waiting for RoverC/);
    const rover = await roverClient(roverPort);
    await bridge.waitFor(/RoverC connected/);

    const { ws, next } = await openBrowser(`ws://127.0.0.1:${port}/ws`);
    await next(/^HELLO,/);

    ws.send("DRIVE,8,0.5");
    ws.send("LIGHT,9,20,0");
    expect(await rover.next(/^LIGHT,/)).toBe("LIGHT,9,20,0");
    await bridge.waitFor(/dropped invalid command/);
  });

  it("closes the operator when the rover disappears", async () => {
    const port = await freePort();
    const roverPort = await freePort();
    const bridge = startBridge(["--port", String(port), "--rover-port", String(roverPort), "--no-ui"]);
    await bridge.waitFor(/waiting for RoverC/);
    const rover = await roverClient(roverPort);
    await bridge.waitFor(/RoverC connected/);

    const { next, closed } = await openBrowser(`ws://127.0.0.1:${port}/ws`);
    await next(/^HELLO,/);
    rover.socket.destroy();
    expect((await closed).code).toBe(1013);
  });

  it("serves a clearly-labelled mock when --mock is used", async () => {
    const port = await freePort();
    const bridge = startBridge(["--port", String(port), "--mock", "--no-ui"]);
    await bridge.waitFor(/MOCK mode/);

    const { ws, next } = await openBrowser(`ws://127.0.0.1:${port}/ws`);
    expect(await next(/^HELLO,/)).toContain(",mock,");

    ws.send("DRIVE,5,0.20,0.00,1");
    let ack = 0;
    for (let i = 0; i < 5 && ack < 5; i++) {
      const status = await next(/^STATUS,/, 3000);
      ack = Number(status.split(",")[3]);
    }
    expect(ack).toBeGreaterThanOrEqual(5);
  });

  it("requires the bridge token on /ws, then accepts it as a subprotocol", async () => {
    const token = "b".repeat(64);
    const port = await freePort();
    const bridge = startBridge(["--port", String(port), "--mock", "--no-ui"], { VEIL_BRIDGE_TOKEN: token });
    await bridge.waitFor(/token sign-in required/);

    expect(await handshake(`ws://127.0.0.1:${port}/ws`)).toBe(401);
    expect(await handshake(`ws://127.0.0.1:${port}/ws`, {
      headers: { Authorization: `Bearer ${"c".repeat(64)}` },
    })).toBe(401);

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, ["veil-v1", `veil-token.${token}`]);
    sockets.add(ws);
    const next = inbox(ws);
    await new Promise<void>((ok, bad) => { ws.once("open", () => ok()); ws.once("error", bad); });
    expect(await next(/^HELLO,/)).toContain(",mock,");
  });

  it("signs in with the token and accepts the HttpOnly session cookie", async () => {
    const token = "d".repeat(64);
    const port = await freePort();
    const bridge = startBridge(["--port", String(port), "--mock"], { VEIL_BRIDGE_TOKEN: token });
    await bridge.waitFor(/token sign-in required/);

    const page = await fetch(`http://127.0.0.1:${port}/login`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Bridge token");

    const bad = await fetch(`http://127.0.0.1:${port}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: "wrong" }).toString(),
      redirect: "manual",
    });
    expect(bad.status).toBe(401);

    const signIn = await fetch(`http://127.0.0.1:${port}/login`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token }).toString(),
      redirect: "manual",
    });
    expect(signIn.status).toBe(303);
    const setCookie = signIn.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/HttpOnly/);
    const cookie = setCookie.split(";")[0];

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { Cookie: cookie } });
    sockets.add(ws);
    const next = inbox(ws);
    await new Promise<void>((ok, bad) => { ws.once("open", () => ok()); ws.once("error", bad); });
    expect(await next(/^HELLO,/)).toContain(",mock,");

    const home = await fetch(`http://127.0.0.1:${port}/`, { headers: { Cookie: cookie }, redirect: "manual" });
    expect([200, 404]).toContain(home.status); // 404 when UI/dist has not been built
    const anonymous = await fetch(`http://127.0.0.1:${port}/`, { redirect: "manual" });
    expect(anonymous.status).toBe(302);
    expect(anonymous.headers.get("location")).toBe("/login");
  });

  it("rejects a rover that does not send the AUTH token", async () => {
    const roverToken = "e".repeat(64);
    const port = await freePort();
    const roverPort = await freePort();
    const bridge = startBridge(
      ["--port", String(port), "--rover-port", String(roverPort), "--no-ui"],
      { VEIL_ROVER_TOKEN: roverToken },
    );
    await bridge.waitFor(/waiting for RoverC/);

    const first = await roverClient(roverPort);
    first.socket.write("HELLO,1,hardware,rogue/1\n");
    await bridge.waitFor(/RoverC auth failed/);
    first.socket.destroy();

    const rover = await roverClient(roverPort);
    rover.socket.write(`AUTH,${roverToken}\n`);
    rover.socket.write("HELLO,1,hardware,test-rover/9\n");
    await bridge.waitFor(/RoverC authenticated/);

    const { next } = await openBrowser(`ws://127.0.0.1:${port}/ws`);
    expect(await next(/^HELLO,/)).toBe("HELLO,1,hardware,roverc-bridge/1.0");
  });
});
