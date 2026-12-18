#!/usr/bin/env node
// Capture every VEIL screen and camera angle.
// Usage (from UI/): npm run build && node tests/e2e/capture-all.mjs
// Output: VEIL_CAPTURE_DIR (default: ../veil-ui-captures-<date>)
import { execFileSync, spawn } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright";

const port = 18760;
const base = `http://127.0.0.1:${port}/`;
const outDir = path.resolve(process.env.VEIL_CAPTURE_DIR || `../veil-ui-captures-${new Date().toISOString().slice(0, 10)}`);
const shots = [];

const bridge = spawn(process.execPath, [
  "tools/veil-bridge.mjs", "--mock", "--host", "127.0.0.1", "--port", String(port),
  "--rover-host", "127.0.0.1", "--rover-port", String(port + 1),
], { stdio: "inherit" });

let browser;
let launcherBridge;
let multiBridge;
let remoteBridge;
try {
  await mkdir(outDir, { recursive: true });
  for (let attempt = 0; ; attempt++) {
    if ((await fetch(base).catch(() => null))?.ok) break;
    if (attempt >= 50) throw new Error("Mock bridge did not serve the built UI");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: [
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
      "--disable-features=WebRtcHideLocalIpsWithMdns",
    ],
  });

  // --- Desktop -------------------------------------------------------------
  const desktop = { width: 1440, height: 900 };
  const page = await browser.newPage({ viewport: desktop });
  let allowRobot = false;
  await page.routeWebSocket("**/ws", (socket) => {
    if (allowRobot) socket.connectToServer();
    else socket.close();
  });
  await page.goto(base);
  await page.getByText("ยังไม่พบหุ่นยนต์", { exact: true }).waitFor();
  await settle(page);
  await capture(page, "desktop-01-home-discovery");

  allowRobot = true;
  await page.getByRole("button", { name: "ค้นหาอีกครั้ง" }).click({ timeout: 2000 }).catch(() => {});
  await page.getByRole("heading", { name: "ห้องขับ 360°" }).waitFor({ timeout: 20000 });
  await page.getByText("เชื่อมต่อแล้ว · จำลอง", { exact: true }).waitFor();
  await page.locator(".drive-stage canvas").waitFor();
  await settle(page, 1200);
  await capture(page, "desktop-02-drive-console");

  const angles = [
    ["front", 0, 0, .5, .3],
    ["left", 650, 0, .10, .3],
    ["right", -650, 0, .84, .3],
    ["rear", 1300, 0, .04, .3],
    ["overhead", 0, 620, .5, .20],
    ["floor", 0, -620, .5, .86],
    ["rear-high", -900, -380, .15, .70],
  ];
  for (const [name, dx, dy, fracX, fracY] of angles) {
    await dragAngle(page, dx, dy, fracX, fracY);
    await capture(page, `desktop-03-drive-${name}`);
  }
  await dragAngle(page, 0, 0, .5, .3);

  // Overlays available on both modes.
  await page.getByRole("button", { name: "สอนใช้งาน (T)" }).click();
  await settle(page, 700);
  await capture(page, "desktop-04-drive-tour");
  await page.getByRole("button", { name: "ถัดไป" }).click();
  await settle(page, 500);
  await capture(page, "desktop-05-drive-tour-step-2");
  await page.getByRole("button", { name: "ปิดบทเรียน" }).click();
  await settle(page, 400);
  await page.getByRole("button", { name: "ผังปุ่ม VR (H)" }).click();
  await settle(page, 500);
  await capture(page, "desktop-06-drive-vr-guide");
  await page.keyboard.press("h");
  await page.getByRole("button", { name: "Debug", exact: true }).click();
  await settle(page, 700);
  await capture(page, "desktop-07-drive-debug");
  await page.getByRole("button", { name: "ปิดหน้าต่างสถานะ" }).click();

  // VEIL mode: reset the view before capturing each angle.
  await page.getByRole("button", { name: "VEIL (2)", exact: true }).click();
  await page.getByText("Camera unavailable in simulation", { exact: true }).waitFor();
  await settle(page, 900);
  await capture(page, "desktop-08-veil-console");

  for (const [name, dx, dy, fracX, fracY] of angles) {
    await dragAngle(page, dx, dy, fracX, fracY);
    await capture(page, `desktop-09-veil-${name}`);
  }
  await dragAngle(page, 0, 0, .5, .3);

  await page.getByRole("button", { name: "Debug", exact: true }).click();
  await settle(page, 700);
  await capture(page, "desktop-10-veil-debug");
  await page.getByRole("button", { name: "ปิดหน้าต่างสถานะ" }).click();
  await page.getByRole("button", { name: "ผังปุ่ม VR (H)" }).click();
  await settle(page, 500);
  await capture(page, "desktop-11-veil-vr-guide");
  await page.keyboard.press("h");
  await page.close();

  // --- Mobile --------------------------------------------------------------
  const mobile = { width: 390, height: 844 };
  const phone = await browser.newPage({ viewport: mobile });
  allowRobot = false;
  await phone.routeWebSocket("**/ws", (socket) => {
    if (allowRobot) socket.connectToServer();
    else socket.close();
  });
  await phone.goto(base);
  await phone.getByText("ยังไม่พบหุ่นยนต์", { exact: true }).waitFor();
  await settle(phone);
  await capture(phone, "mobile-01-home-discovery");

  allowRobot = true;
  await phone.getByRole("button", { name: "ค้นหาอีกครั้ง" }).click({ timeout: 2000 }).catch(() => {});
  await phone.getByRole("heading", { name: "ห้องขับ 360°" }).waitFor({ timeout: 20000 });
  await phone.locator(".drive-stage canvas").waitFor();
  await settle(phone, 1200);
  await capture(phone, "mobile-02-drive-optics");

  await phone.getByRole("button", { name: "ขับเคลื่อน", exact: true }).click();
  await settle(phone, 500);
  await capture(phone, "mobile-03-drive-motion");
  await phone.getByRole("button", { name: "สุขภาพระบบ", exact: true }).click();
  await settle(phone, 500);
  await capture(phone, "mobile-04-drive-health");
  await phone.getByRole("button", { name: "กล้อง & เสียง", exact: true }).click();

  await phone.getByRole("button", { name: "VEIL (2)", exact: true }).click();
  await phone.locator(".perception-status").waitFor();
  await settle(phone, 900);
  await capture(phone, "mobile-05-veil-optics");
  await phone.getByRole("button", { name: "ขับเคลื่อน", exact: true }).click();
  await settle(phone, 500);
  await capture(phone, "mobile-06-veil-drive-tab");
  await phone.getByRole("button", { name: "กล้อง & เสียง", exact: true }).click();
  await phone.getByRole("button", { name: "Debug", exact: true }).click();
  await settle(phone, 700);
  await capture(phone, "mobile-07-veil-debug");
  await phone.getByRole("button", { name: "ปิดหน้าต่างสถานะ" }).click();
  await phone.close();

  // --- Pi launcher (only rendered on a *.vercel.app hostname) --------------
  // vercel.app is HSTS, so the launcher needs a real TLS listener.
  const certDir = path.join(os.tmpdir(), "veil-capture-cert");
  await mkdir(certDir, { recursive: true });
  const certFile = path.join(certDir, "cert.pem");
  const keyFile = path.join(certDir, "key.pem");
  execFileSync("openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2",
    "-keyout", keyFile, "-out", certFile,
    "-subj", "/CN=veil.vercel.app",
    "-addext", "subjectAltName=DNS:veil.vercel.app",
  ], { stdio: "ignore" });
  const launcherPort = port + 10;
  launcherBridge = spawn(process.execPath, [
    "tools/veil-bridge.mjs", "--mock", "--host", "127.0.0.1", "--port", String(launcherPort),
    "--rover-host", "127.0.0.1", "--rover-port", String(launcherPort + 1),
    "--cert", certFile, "--key", keyFile,
  ], { stdio: "inherit" });

  const launcherBrowser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    args: [
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
      "--host-resolver-rules=MAP veil.vercel.app 127.0.0.1",
    ],
  });
  try {
    for (const viewport of [desktop, mobile]) {
      const context = await launcherBrowser.newContext({ viewport, ignoreHTTPSErrors: true });
      const p = await context.newPage();
      for (let attempt = 0; ; attempt++) {
        try {
          await p.goto(`https://veil.vercel.app:${launcherPort}/`);
          break;
        } catch (error) {
          if (attempt >= 50) throw error;
          await p.waitForTimeout(200);
        }
      }
      await p.getByText("เชื่อมต่อกับ Raspberry Pi", { exact: true }).waitFor({ timeout: 15000 });
      await settle(p);
      await capture(p, `${viewport.width < 500 ? "mobile" : "desktop"}-00-home-launcher`);
      await context.close();
    }
  } finally {
    await launcherBrowser.close();
  }

  // --- Home states: busy and RoverC not ready -----------------------------
  const states = await browser.newPage({ viewport: desktop });
  let stateMode = "busy";
  await states.routeWebSocket("**/ws", (socket) => {
    if (stateMode === "busy") {
      void socket.close({ code: 1013, reason: "Another operator is already connected" });
    } else {
      void socket.close({ code: 1012, reason: "RoverC not ready" });
    }
  });
  await states.goto(base);
  await states.getByText("พบหุ่นยนต์ แต่มีผู้ควบคุมอยู่", { exact: true }).waitFor();
  await settle(states);
  await capture(states, "desktop-12-home-busy");
  stateMode = "not-ready";
  await states.goto(base);
  await states.getByText("พบบอร์ด Pi แล้ว แต่ RoverC ยังไม่พร้อม", { exact: true }).waitFor();
  await settle(states);
  await capture(states, "desktop-13-home-not-ready");
  await states.close();

  // --- Live video, E-STOP and link loss -----------------------------------
  {
    const live = await openLivePage(browser, desktop);
    await live.page.waitForTimeout(2500);
    await capture(live.page, "desktop-14-drive-live");
    await live.page.getByRole("button", { name: "E-STOP", exact: true }).click();
    await live.page.getByRole("button", { name: "ปลดล็อก E-STOP" }).waitFor();
    await settle(live.page, 500);
    await capture(live.page, "desktop-15-drive-estop");
    await live.page.getByRole("button", { name: "ปลดล็อก E-STOP" }).click();
    await live.page.getByRole("button", { name: "VEIL (2)", exact: true }).click();
    await live.page.getByText("Live robot vision", { exact: true }).waitFor();
    await settle(live.page, 900);
    await capture(live.page, "desktop-16-veil-live");
    await live.page.getByRole("button", { name: "DRIVE (1)", exact: true }).click();
    await live.dropLink();
    await live.page.getByText("กำลังเชื่อมต่อใหม่…", { exact: true }).waitFor();
    await settle(live.page, 500);
    await capture(live.page, "desktop-17-drive-link-lost");
    await live.page.close();
  }
  {
    const live = await openLivePage(browser, mobile);
    await live.page.getByRole("button", { name: "VEIL (2)", exact: true }).click();
    await live.page.getByText("Live robot vision", { exact: true }).waitFor();
    await settle(live.page, 900);
    await capture(live.page, "mobile-08-veil-live");
    await live.page.close();
  }

  // --- Two robots discovered ----------------------------------------------
  const multiPort = port + 20;
  const remotePort = port + 22;
  execFileSync("npx", ["vite", "build", "--outDir", ".capture-dist"], {
    env: { ...process.env, VITE_VEIL_ROBOTS: `http://127.0.0.1:${remotePort}` },
    stdio: "ignore",
  });
  multiBridge = spawn(process.execPath, [
    "tools/veil-bridge.mjs", "--mock", "--host", "127.0.0.1", "--port", String(multiPort),
    "--rover-host", "127.0.0.1", "--rover-port", String(multiPort + 1), "--dist", ".capture-dist",
  ], { stdio: "inherit" });
  remoteBridge = spawn(process.execPath, [
    "tools/veil-bridge.mjs", "--mock", "--no-ui", "--host", "127.0.0.1", "--port", String(remotePort),
    "--rover-host", "127.0.0.1", "--rover-port", String(remotePort + 1),
  ], {
    // The page is served by the other bridge, so allow its origin explicitly.
    env: { ...process.env, VEIL_BRIDGE_ALLOW_ORIGIN: `http://127.0.0.1:${multiPort}` },
    stdio: "inherit",
  });
  for (let attempt = 0; ; attempt++) {
    const [served, remoteReady] = await Promise.all([
      fetch(`http://127.0.0.1:${multiPort}/`).catch(() => null),
      fetch(`http://127.0.0.1:${remotePort}/healthz`).catch(() => null),
    ]);
    if (served?.ok && remoteReady?.ok) break;
    if (attempt >= 50) throw new Error("Multi-robot bridges did not come up");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await new Promise((resolve) => setTimeout(resolve, 300));
  const multi = await browser.newPage({ viewport: desktop });
  await multi.goto(`http://127.0.0.1:${multiPort}/`);
  await multi.getByText("พบหุ่นยนต์ 2 ตัว", { exact: true }).waitFor({ timeout: 20000 });
  await settle(multi);
  await capture(multi, "desktop-18-home-two-robots");
  await multi.close();

  await writeGallery();
  console.log(`\nCaptured ${shots.length} screenshots in ${outDir}`);
  console.log(`Open ${path.join(outDir, "index.html")} for the contact sheet.`);
} finally {
  await browser?.close();
  bridge.kill();
  launcherBridge?.kill();
  multiBridge?.kill();
  remoteBridge?.kill();
  await rm(".capture-dist", { recursive: true, force: true });
}

async function settle(page, extra = 400) {
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(extra);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}

async function dragAngle(page, dx, dy, fracX, fracY) {
  await page.keyboard.press("r");
  await settle(page, 250);
  if (!dx && !dy) return;
  const box = await page.locator(".drive-stage canvas").boundingBox();
  if (!box) throw new Error("Canvas is not visible");
  const x = box.x + box.width * fracX;
  const y = box.y + box.height * fracY;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}

/** Opens the drive room with a fake hardware robot and a synthetic WebRTC test pattern. */
async function openLivePage(browserInstance, viewport) {
  const page = await browserInstance.newPage({ viewport });
  let socket;
  let allow = true;
  await page.routeWebSocket("**/ws", (ws) => {
    if (!allow) {
      void ws.close({ code: 1011, reason: "capture link blocked" });
      return;
    }
    socket = ws;
    ws.onMessage(() => {});
    ws.send("HELLO,1,hardware,browser-camera-test");
    ws.send("STATUS,2,8.2,0");
  });
  await page.route("**/cam/whep", async (route) => {
    if (route.request().method() !== "POST") {
      await route.fulfill({ status: 204 });
      return;
    }
    const answer = await page.evaluate(async (sdp) => {
      const peer = new RTCPeerConnection();
      const chart = document.createElement("canvas");
      chart.width = 480;
      chart.height = 360;
      const cx = chart.getContext("2d");
      const paint = () => {
        cx.fillStyle = "#244e44";
        cx.fillRect(0, 0, 480, 360);
        cx.fillStyle = "#e4d0a4";
        cx.font = "bold 29px monospace";
        cx.fillText("VEIL · TEST PATTERN", 62, 189);
        cx.strokeStyle = "#e4d0a4";
        cx.strokeRect(28, 28, 424, 304);
      };
      paint();
      const feed = chart.captureStream(12);
      setInterval(paint, 83);
      await peer.setRemoteDescription({ type: "offer", sdp });
      peer.addTrack(feed.getVideoTracks()[0], feed);
      await peer.setLocalDescription(await peer.createAnswer());
      if (peer.iceGatheringState !== "complete") {
        await new Promise((resolve) => {
          peer.addEventListener("icegatheringstatechange", () => {
            if (peer.iceGatheringState === "complete") resolve();
          });
        });
      }
      return peer.localDescription.sdp;
    }, route.request().postData());
    await route.fulfill({ status: 201, contentType: "application/sdp", body: answer });
  });
  await page.addInitScript(() => {
    const Peer = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Peer {
      constructor(opts) {
        super(opts);
        if (opts) window.veilReceiver = this;
      }
    };
  });
  await page.goto(base);
  await page.getByRole("heading", { name: "ห้องขับ 360°" }).waitFor();
  await page.locator(".drive-stage canvas").waitFor();
  return {
    page,
    dropLink: async () => {
      allow = false;
      await socket?.close({ code: 4000, reason: "capture link loss" });
    },
  };
}

async function capture(page, name) {
  const file = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: file });
  shots.push(name);
  console.log(`  ${name}.png`);
}

async function writeGallery() {
  const cards = shots.map((name) => `
    <figure>
      <a href="./${name}.png"><img src="./${name}.png" alt="${name}" loading="lazy"></a>
      <figcaption>${name.replace(/^(desktop|mobile)-/, "$1 · ").replaceAll("-", " ")}</figcaption>
    </figure>`).join("");
  const html = `<!doctype html>
<html lang="th">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>VEIL UI captures</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 32px; background: #0b0b0c; color: #eae2d4;
         font-family: Inter, "IBM Plex Sans Thai", system-ui, sans-serif; }
  h1 { font-weight: 500; letter-spacing: .02em; margin: 0 0 8px; }
  p { color: #9b958c; margin: 0 0 28px; }
  .grid { columns: 4 280px; column-gap: 18px; }
  figure { margin: 0 0 18px; break-inside: avoid; background: #151517; border: 1px solid #2a2a2e; border-radius: 12px; overflow: hidden; }
  img { display: block; width: 100%; height: auto; }
  figcaption { padding: 10px 12px; font-size: 12px; color: #b7b0a5; text-transform: uppercase; letter-spacing: .08em; }
</style>
</head>
<body>
  <h1>VEIL · UI captures</h1>
  <p>${shots.length} screenshots · ${new Date().toISOString().slice(0, 10)} · mock robot · simulated camera and synthetic WebRTC test pattern</p>
  <div class="grid">${cards}</div>
</body>
</html>`;
  await writeFile(path.join(outDir, "index.html"), html);
}
