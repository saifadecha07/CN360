#!/usr/bin/env node
// Run npm run build first. CHROME_PATH can point to a system Chromium.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const base = "http://127.0.0.1:18750/";
const bridge = spawn(process.execPath, [
  "tools/veil-bridge.mjs", "--mock", "--host", "127.0.0.1", "--port", "18750", "--rover-host", "127.0.0.1", "--rover-port", "18751",
], { stdio: "inherit" });

let browser;
try {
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
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport });
    // Observe native playback, retaining the real decoder and audio graph.
    await page.addInitScript(() => {
      const decode = AudioContext.prototype.decodeAudioData;
      AudioContext.prototype.decodeAudioData = async function (...args) {
        const buffer = await decode.apply(this, args);
        if (Math.abs(buffer.duration - 3.36) < .001) window.veilBankReady = true;
        return buffer;
      };
      const start = AudioBufferSourceNode.prototype.start;
      window.veilCueOffsets = [];
      AudioBufferSourceNode.prototype.start = function (...args) {
        if (this.buffer?.sampleRate && args.length === 3) window.veilCueOffsets.push(args[1]);
        return start.apply(this, args);
      };
    });
    const messages = [];
    const errors = [];
    const servedAssets = new Set();
    page.on("response", (response) => {
      if (response.ok() && response.url().endsWith(".glb")) servedAssets.add(new URL(response.url()).pathname);
    });
    page.on("console", (message) => {
      if (message.type() === "error" && !message.text().includes("Failed to load resource")) errors.push(message.text());
    });
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("websocket", (socket) => socket.on("framesent", ({ payload }) => messages.push(String(payload))));
    let allowRobot = false;
    await page.routeWebSocket("**/ws", (socket) => {
      if (allowRobot) socket.connectToServer();
      else socket.close();
    });
    await page.goto(base);
    await page.getByText("ยังไม่พบหุ่นยนต์", { exact: true }).waitFor();
    assert.ok(await page.getByText("เชื่อมต่ออุปกรณ์นี้กับ Wi-Fi เดียวกัน", { exact: true }).isVisible());
    await capture(page, viewport, "launcher");

    allowRobot = true;
    if (viewport.width < 500) await page.getByRole("button", { name: "ค้นหาอีกครั้ง" }).click();
    await page.getByRole("heading", { name: "ห้องขับ 360°" }).waitFor();
    await page.getByText("เชื่อมต่อแล้ว · จำลอง", { exact: true }).waitFor();
    await page.locator(".drive-stage canvas").waitFor();
    assert.equal(await page.getByRole("button", { name: "DRIVE (1)", exact: true }).getAttribute("aria-pressed"), "true");
    assert.ok(await page.getByRole("group", { name: "ปรับมุมกล้อง" }).isVisible());
    assert.equal(messages.length, 0, "Discovery must never send drive commands");

    const second = await browser.newPage({ viewport });
    await second.goto(base);
    await second.getByText("พบหุ่นยนต์ แต่มีผู้ควบคุมอยู่", { exact: true }).waitFor();
    await second.close();

    await page.keyboard.down("w");
    await expectFrame(messages, /^DRIVE,\d+,0\.65(?:0+)?,0(?:\.0+)?,1$/);
    await page.keyboard.up("w");
    await expectFrame(messages, /^DRIVE,\d+,0(?:\.0+)?,0(?:\.0+)?,1$/);
    {
      const canvas = page.locator(".drive-stage canvas");
      await page.getByRole("button", { name: "VEIL (2)", exact: true }).click();
      assert.equal(await page.getByRole("button", { name: "VEIL (2)", exact: true }).getAttribute("aria-pressed"), "true");
      assert.equal(await page.getByRole("group", { name: "ปรับมุมกล้อง" }).isVisible(), false);
      assert.ok(await page.getByRole("button", { name: "E-STOP", exact: true }).isVisible());
      await page.getByText("Camera unavailable in simulation", { exact: true }).waitFor();
      const box = await canvas.boundingBox();
      assert.ok(box);
      await assertAssets(servedAssets);
      await page.waitForTimeout(450);
      await capture(page, viewport, "veil-front");
      const beforeLook = messages.length;
      await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.3, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(250);
      await capture(page, viewport, "veil-oblique");
      if (viewport.width < 500 && process.env.VEIL_SCREENSHOTS) {
        await page.getByRole("button", { name: "ขับเคลื่อน", exact: true }).click();
        await capture(page, viewport, "veil-drive-tab");
        await page.getByRole("button", { name: "กล้อง & เสียง", exact: true }).click();
        await page.getByRole("button", { name: "Debug", exact: true }).click();
        await capture(page, viewport, "veil-debug");
        await page.getByRole("button", { name: "ปิดหน้าต่างสถานะ", exact: true }).click();
      }
      if (viewport.width > 1000 && process.env.VEIL_SCREENSHOTS) {
        for (const [name, dx, dy, fracX] of [
          ["port", 649, 0, .10], ["starboard", -649, 0, .84], ["aft", 1295, 0, .04],
          ["ceiling", 0, 620, .50], ["floor", 0, -620, .50],
        ]) {
          await page.keyboard.press("r");
          const x = box.x + box.width * fracX;
          const y = box.y + (dy < 0 ? box.height * .86 : box.height * .20);
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x + dx, y + dy, { steps: 6 });
          await page.mouse.up();
          await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
          await capture(page, viewport, "veil-" + name);
        }
      }
      const look = messages.slice(beforeLook);
      assert.ok(look.some(m => /^HEAD,/.test(m)), "VEIL drag must turn the robot head (HEAD)");
      assert.ok(!look.some(m => /^DRIVE,/.test(m)), "VEIL look must never drive the RoverC base");
      await page.keyboard.press("r");
      const cueDownload = page.waitForResponse(response =>
        response.url().endsWith("/veil/register-cues.wav") && response.ok());
      await page.getByRole("button", { name: "Sound off" }).click();
      await (await cueDownload).finished();
      await page.waitForFunction(() => window.veilBankReady);
      assert.equal(await page.getByRole("button", { name: "Sound on" }).getAttribute("aria-pressed"), "true");
      await page.getByRole("button", { name: "DRIVE (1)", exact: true }).click();
      await page.waitForFunction(() => window.veilCueOffsets.includes(.48));
      await capture(page, viewport, "drive");
    }
    await page.getByRole("button", { name: /หน้าหลัก/ }).click();
    await page.getByRole("button", { name: /CN360/ }).waitFor();
    assert.deepEqual(errors, []);
    console.log(`PASS ${viewport.width}px: Wi-Fi instructions, discovery, busy status, 360° canvas, drive and stop, return home`);
    await page.close();
  }
  await verifyDecodedVideo(browser, { width: 1440, height: 900 });
  if (process.env.VEIL_SCREENSHOTS) {
    await verifyDecodedVideo(browser, { width: 390, height: 844 });
  }
} finally {
  await browser?.close();
  bridge.kill();
}

async function expectFrame(messages, pattern) {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (messages.some((frame) => pattern.test(frame))) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`No frame matched ${pattern}. Received ${messages.join(" | ")}`);
}

async function assertAssets(servedAssets) {
  const required = [
    "/veil/drive-cockpit.glb",
    "/veil/optical-chamber.glb",
    "/veil/rover-topology.glb",
  ];
  for (let attempt = 0; attempt < 100 && required.some((a) => !servedAssets.has(a)); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  for (const asset of required) {
    assert.ok(servedAssets.has(asset), `Missing required 3D asset ${asset}; saw ${[...servedAssets].join(", ")}`);
  }
}

async function capture(page, viewport, name) {
  if (process.env.VEIL_SCREENSHOTS) {
    await page.screenshot({ path: `${process.env.VEIL_SCREENSHOTS}/${viewport.width}-${name}.png` });
  }
}

async function verifyDecodedVideo(browser, viewport = { width: 1440, height: 900 }) {
  const page = await browser.newPage({ viewport });
  const commands = [];
  const errors = [];
  let cameraOffline = false;
  page.on("pageerror", (error) => errors.push(error.message));
  await page.routeWebSocket("**/ws", (socket) => {
    // This browser receives a test handshake and never connects to a robot.
    socket.onMessage((message) => commands.push(message));
    socket.send("HELLO,1,hardware,browser-camera-test");
    socket.send("STATUS,2,8.2,0");
  });
  await page.route("**/cam/whep", async (route) => {
    if (route.request().method() !== "POST") {
      await route.fulfill({ status: 204 });
      return;
    }
    if (cameraOffline) {
      await route.fulfill({ status: 404 });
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
      const timer = setInterval(paint, 83);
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
      window.stopVeilTestCamera = () => {
        clearInterval(timer);
        for (const track of feed.getTracks()) track.stop();
        peer.close();
        // Simulate the camera receiver's track-ending event without a long ICE timeout.
        window.veilReceiver?.getReceivers().find((receiver) => receiver.track.kind === "video")
          ?.track.dispatchEvent(new Event("ended"));
      };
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
  try {
    await page.goto(base);
    await page.getByRole("button", { name: "VEIL (2)", exact: true }).click();
    await page.getByText("Live robot vision", { exact: true }).waitFor();
    // Check the rendered optical surface as well as the transport state.
    // The chart is green at this point, away from the border and lettering.
    let chartVisible = false;
    const sampleX = viewport.width > 500 ? 650 : 195;
    const sampleY = viewport.width > 500 ? 260 : 300;
    for (let attempt = 0; attempt < 16 && !chartVisible; attempt++) {
      const pixel = await page.screenshot({ clip: { x: sampleX, y: sampleY, width: 4, height: 4 } });
      chartVisible = await page.evaluate(async data => {
        const img = new Image();
        img.src = "data:image/png;base64," + data;
        await img.decode();
        const ctx = document.createElement("canvas").getContext("2d");
        ctx.drawImage(img, 0, 0);
        const [r, g, b] = ctx.getImageData(1, 1, 1, 1).data;
        return g > 45 && g > r + 18 && b > r + 12;
      }, pixel.toString("base64"));
      if (!chartVisible) await page.waitForTimeout(250);
    }
    assert.ok(chartVisible, "Decoded chart must reach the visible VEIL aperture");
    await capture(page, viewport, "veil-test-video");
    cameraOffline = true;
    await page.evaluate(() => window.stopVeilTestCamera());
    await page.getByText("Camera offline", { exact: true }).waitFor();
    await capture(page, viewport, "veil-camera-offline");
    assert.deepEqual(commands, []);
    assert.deepEqual(errors, []);
    console.log("PASS decoded 4:3 WebRTC test pattern, camera loss, and passive VEIL entry");
  } finally {
    await page.close();
  }
}
