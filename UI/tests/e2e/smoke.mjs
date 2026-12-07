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
    assert.ok(await page.getByText("เชื่อมต่ออุปกรณ์นี้กับ Wi-Fi เดียวกัน", { exact: true }).isVisible());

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
    if (viewport.width > 500) {
      const canvas = page.locator(".drive-stage canvas");
      await page.getByRole("button", { name: "VEIL (2)", exact: true }).click();
      assert.equal(await page.getByRole("button", { name: "VEIL (2)", exact: true }).getAttribute("aria-pressed"), "true");
      assert.equal(await page.getByRole("group", { name: "ปรับมุมกล้อง" }).isVisible(), false);
      assert.ok(await page.getByRole("button", { name: "E-STOP", exact: true }).isVisible());
      await expectFrame(messages, /^HEAD,\d+,0\.0,20\.0,0\.0$/);
      const box = await canvas.boundingBox();
      assert.ok(box);
      const clip = { x: Math.round(box.x + box.width / 2 - 60), y: Math.round(box.y + box.height / 2 - 30), width: 120, height: 60 };
      const centered = await page.screenshot({ clip });
      await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.3, { steps: 8 });
      await page.mouse.up();
      await expectFrame(messages, /^DRIVE,\d+,0\.00,-0\.(?!00)\d\d,1$/);
      const turned = await page.screenshot({ clip });
      assert.ok(turned.equals(centered), "PC VEIL camera must stay fixed in the viewport after mouse look");
      await page.getByRole("button", { name: "DRIVE (1)", exact: true }).click();
    }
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
