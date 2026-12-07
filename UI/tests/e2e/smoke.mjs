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
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  });
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const page = await browser.newPage({ viewport });
    const messages = [];
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("websocket", (socket) => socket.on("framesent", ({ payload }) => messages.push(String(payload))));
    let allowRobot = false;
    await page.routeWebSocket("**/ws", (socket) => {
      if (allowRobot) socket.connectToServer();
      else socket.close();
    });
    await page.goto(base);
    await page.getByText("ยังไม่พบหุ่นยนต์", { exact: true }).waitFor();
    assert.equal(await page.getByText("veil1234", { exact: true }).count(), 1);

    allowRobot = true;
    if (viewport.width < 500) await page.getByRole("button", { name: "ค้นหาอีกครั้ง" }).click();
    await page.getByRole("heading", { name: "ห้องขับ 360°" }).waitFor();
    await page.getByText("เชื่อมต่อแล้ว · จำลอง", { exact: true }).waitFor();
    await page.locator(".drive-stage canvas").waitFor();
    assert.equal(messages.length, 0, "Discovery must never send drive commands");

    const second = await browser.newPage({ viewport });
    await second.goto(base);
    await second.getByText("พบหุ่นยนต์ แต่มีผู้ควบคุมอยู่", { exact: true }).waitFor();
    await second.close();

    await page.keyboard.down("w");
    await expectFrame(messages, /^DRIVE,\d+,0\.65(?:0+)?,0(?:\.0+)?,1$/);
    await page.keyboard.up("w");
    await expectFrame(messages, /^DRIVE,\d+,0(?:\.0+)?,0(?:\.0+)?,1$/);
    await page.getByRole("button", { name: /หน้าหลัก/ }).click();
    await page.getByRole("button", { name: /CN360/ }).waitFor();
    assert.deepEqual(errors, []);
    console.log(`PASS ${viewport.width}px: Wi-Fi instructions, discovery, busy status, 360° canvas, drive and stop, return home`);
    await page.close();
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
