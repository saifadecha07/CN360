# CN360 — VEIL VR Robotics Control Room

[![VEIL Web App](https://img.shields.io/badge/VEIL_Web-veil--rho--six.vercel.app-black?style=for-the-badge&logo=vercel)](https://veil-rho-six.vercel.app)
[![Platform](https://img.shields.io/badge/Platform-PICO_4_VR_(WebXR)-purple?style=for-the-badge&logo=oculus&logoColor=white)]()
[![Stack](https://img.shields.io/badge/Stack-Three.js_•_Raspberry_Pi_•_WebRTC-orange?style=for-the-badge&logo=raspberry-pi&logoColor=white)]()

> **VEIL (Virtual Exploration & Immersive Link)** — ระบบควบคุมหุ่นยนต์สำรวจพื้นที่แคบ CN360 ผ่านห้องควบคุมเสมือนจริง **Immersive 3D VR Control Room** สำหรับแว่น **PICO 4 (WebXR)** พร้อม **PC Desktop Simulator** สำหรับพัฒนาและทดสอบ

* **VEIL Production Web App (Vercel):** https://veil-rho-six.vercel.app
* **โครงสร้างไฟล์ทั้งหมด:** [`PROJECT_STRUCTURE.md`](PROJECT_STRUCTURE.md)
* **คู่มือฝั่ง Web UI & VR Cockpit:** [`UI/README.md`](UI/README.md)
* **คู่มือฝั่ง Raspberry Pi:** [`Robot/RaspberryPi/README.md`](Robot/RaspberryPi/README.md)

---

## ความสามารถหลักของระบบที่มีอยู่ (Implemented System)

### 1. VEIL 3D Fixed VR Cockpit (`UI/src/cockpit/`)
ห้องควบคุม 3 มิติแบบ Seated VR ที่ผู้ใช้งานนั่งประจำ **Central Operator Station** หันมองรอบห้องได้ 360° และโต้ตอบกับอุปกรณ์ในห้องผ่าน VR Controllers หรือเมาส์:
- **สถาปัตยกรรม 3 มิติจริง:** ออกแบบด้วย Three.js PBR Materials ภายใต้อัตลักษณ์ VEIL (Obsidian Black `#100A09`, Dark Burgundy `#301612`, Blood Red `#812E27`, Champagne Gold `#D5A85E`, Warm Ivory `#F3E6D0`) พร้อมพื้นหินดำสะท้อนแสง, เพดานวงแหวนทอง, ผนัง Burgundy, จอผนังข้าง (Safety Matrix & Wire Telemetry) และเก้าอี้นั่งควบคุม
- **จอแสดงผลในห้อง 3D:**
  - **Main Panoramic Robot Display:** จอโค้งขนาดใหญ่แสดงภาพสด WebRTC (`/cam/whep`) รองรับ Digital Zoom `1.0×–2.5×` โดยไม่เปลี่ยน FOV ของแว่น VR
  - **Left Robot Status Display:** แสดงสถานะจริง (`ONLINE · HARDWARE` / `SIMULATED` / `UNVERIFIED`), แรงดันแบตเตอรี่, `/health` (อุณหภูมิ, กล้อง, ความพร้อม Pan/Tilt และ `ROVER ABSENT` เมื่อยังไม่ต่อชุดขับเคลื่อน)
  - **Right Camera Control Display:** แผงควบคุมกล้อง 3D (`RESET`, `LIGHT`, `ZOOM +`, `ZOOM −`, `TILT ↑`, `TILT ↓`) และมาตรวัดองศา Pan/Tilt
  - **Central Operator Station:** โต๊ะควบคุม 3 ปีก (ปุ่มขับ 3D ทิศทาง, `GEAR 1/2`, ปุ่มหยุดฉุกเฉินสีแดง **Emergency Stop**, ปุ่มสลับโหมด `DRIVE` / `VEIL`, `RECENTER`, `PICO VR`, `TOUR`, `CONTROLS`)

### 2. สองโหมดการทำงาน (`DRIVE` vs `VEIL`)
| โหมด | พฤติกรรม | การใช้ Head Tracking |
|---|---|---|
| **DRIVE** | Traditional Robot Teleoperation — ควบคุมหุ่นผ่านแผงปุ่ม 3D / Thumbstick / WASD และสั่ง Tilt กล้องแยกได้ | หันมองรอบห้อง 360° เท่านั้น **ไม่ส่ง**คำสั่งหมุนกล้องหุ่นยนต์ |
| **VEIL** | First-Person Robot Embodiment — แปลง Relative Head Pose จากจุด Recenter เป็นคำสั่ง `HEAD` และ Yaw ของหุ่นยนต์อย่างนุ่มนวล | ส่งคำสั่ง Tilt (`-30..+45°`) และ Base Yaw (`±90°`) พร้อมตรวจสถานะฮาร์ดแวร์จริง (`HARDWARE` / `UNSUPPORTED` / `SIMULATION`) |

### 3. ระบบแสดงปุ่มควบคุมใน VR & พาทัวร์ห้องควบคุม 3D
- **In-VR PICO 4 Controls Guide (`CONTROLS` / กด `H`):** แผงไดอะแกรมมือซ้าย/ขวาในห้อง 3D แสดงปุ่มทั้งหมด (`Stick`, `Grip Dead-man`, `Trigger`, `X`, `Y`, `A`, `B`) พร้อมไฟไฮไลต์แบบเรียลไทม์ทั้งบนแผงและบนโมเดล Controller 3D ในมือ (เปิดอัตโนมัติเมื่อเข้า VR และปิดได้) + **In-VR Lower HUD** แสดงสถานะ `MODE`, `GRIP`, `GEAR`, `BATTERY`, `FPS`
- **Guided Cockpit Tour 7 สถานี (`TOUR` / กด `T`):** พาทัวร์จุดสำคัญทั้ง 7 จุดรอบห้อง 360° พร้อมวงแหวน Beacon สีทองและลูกศรนำทางเหนือ Gyroscope (ไม่บังคับหมุนกล้องใน VR เพื่อป้องกันอาการ Motion Sickness)

### 4. การควบคุมบน PICO 4 (WebXR) และ PC Desktop Simulator
- **PICO 4 Controllers:**
  - **Trigger:** ชี้เลเซอร์ (Raycast) กด/กดค้างปุ่มและแผงควบคุม 3D พร้อม Haptic Feedback
  - **Grip (ซ้าย/ขวา):** Dead-man Switch (บีบค้างเพื่ออนุญาตขับเคลื่อนด้วย Thumbstick)
  - **Left `X`:** สลับโหมด `DRIVE ↔ VEIL` | **Left `Y`:** `EMERGENCY STOP`
  - **Right `A`:** เปิด/ปิดไฟ `LIGHT` | **Right `B`:** `RECENTER` มุมมอง
- **PC Desktop Simulator:**
  - ลากเมาส์หันมอง 360°, คลิกปุ่มในห้อง 3D, `W/A/S/D` ขับเคลื่อน, `1/2` หรือ `M` สลับโหมด, `R` Recenter, `L` ไฟ, `G` Gear 1/2, `T` พาทัวร์, `H` ผังปุ่ม VR, `Space/Esc` `E-STOP`, ปุ่ม **Debug** เปิดดู Runtime/Telemetry/Health สด (แสดงป้าย `DESKTOP SIMULATION` ชัดเจน ไม่ปลอมสถานะ PICO 4)

### 5. ความปลอดภัยและโปรโตคอล (Safety & Protocol v1)
- **CN360 Protocol v1:** `DRIVE`, `HEAD`, `LIGHT`, `STATUS` (1 Hz), `HELLO` (mock/hardware) ส่งที่ **20 Hz** พร้อม single-operator lock (`1013` busy / `4001` takeover)
- **Safety Invariants:** กด `E-STOP` แล้วส่ง `DRIVE,seq,0.00,0.00,1` ทันทีและล็อกระบบจนกว่าจะกด `RESET`; หลุดการเชื่อมต่อ / ซ่อนแท็บ / จบ VR session จะเข้า Safe State ทันที; ฝั่ง Pi และ RoverC มี Watchdog Failsafe **300 ms** ตัดมอเตอร์อิสระ 2 ชั้น

### 6. สถาปัตยกรรมฝั่งหุ่นยนต์ (`Robot/` & `deployment/`)
- **Raspberry Pi 4B (`Robot/RaspberryPi/`):** `code.py` (aiohttp) ให้บริการ `UI/dist`, `/ws`, `/health`, `/cam/whep` (MediaMTX WebRTC), `hardware.py` (Tilt PWM GPIO13, ACT LED, I2C RoverC / USB JSON RoverC) — รองรับการเข้า VR และดูกล้องได้ทันทีแม้ RoverC ยังไม่ต่อ และสลับพร้อมขับอัตโนมัติเมื่อเสียบสาย USB
- **ESP32 / M5StickC (`Robot/ESP32/`):** เฟิร์มแวร์ MicroPython และ `roverc_usb/` (Arduino USB JSON) สำหรับบอร์ด M5StickC + RoverC Pro
- **Remote Camera Relay (`deployment/` & `UI/api/stream/`):** Docker Compose (MediaMTX + Caddy + coturn) + Vercel Serverless JWT Auth สำหรับกรณีสตรีมข้ามเครือข่าย (VPS)

---

## โครงสร้างโปรเจกต์โดยย่อ

```text
CN360/
├── UI/                  # VEIL Web App + 3D VR Cockpit + WebXR + Desktop Simulator + Tests
├── Robot/
│   ├── RaspberryPi/     # Pi Server (code.py, hardware.py, health.py, MediaMTX, deploy-to-pi.sh)
│   ├── ESP32/           # M5StickC / RoverC firmware (MicroPython + USB JSON)
│   └── ROS2/            # Placeholder สำหรับ ROS 2 bridge ในอนาคต
├── deployment/          # MediaMTX + Caddy + coturn VPS stack
├── TestTools/           # pytest/unittest สำหรับ protocol & health + ws_monitor.py
├── _docs/               # เอกสารสถาปัตยกรรม, BOM, pinout, protocol, streaming
└── UnityProjects/       # โปรเจกต์ต้นแบบ Unity เดิม (Legacy)
```

---

## การทดสอบและใช้งาน (Quick Start)

### 1. ทดสอบบน PC Desktop Simulator (Mock Mode — ไม่ต้องต่อบอร์ดจริง)
```bash
cd UI
npm install
npm run mock      # เทอร์มินัลที่ 1: จำลองหุ่นยนต์ ws://localhost:8765/ws
npm run dev       # เทอร์มินัลที่ 2: เปิด http://localhost:5173
```

### 2. อัปเดตและรันบน Raspberry Pi + PICO 4 (Hardware Mode)
```bash
# บนเครื่อง Mac/PC: build UI และส่งโค้ด + หน้า VR Cockpit ขึ้น Pi ในคำสั่งเดียว
bash Robot/RaspberryPi/deploy-to-pi.sh pi@<IP-ของ-Pi>
```
- **บน PICO 4 (PICO Browser):** ต่อ Wi-Fi วงเดียวกับ Pi (เช่น `veil` / `veil1234`) แล้วเปิด **`https://<IP-ของ-Pi>:8443`** หรือ **`https://veil.local:8443`** (กดยอมรับ Self-signed Certificate ครั้งแรก หรือใช้ `cloudflared` tunnel เพื่อ HTTPS ที่เชื่อถือทันที)
- **เช็กสุขภาพบอร์ด Pi:** `curl -k https://<IP-ของ-Pi>:8443/health`

### 3. ชุดทดสอบอัตโนมัติ (Automated Verification)
```bash
# ฝั่ง UI (TypeScript, Build, Unit/Integration Tests, Playwright E2E)
cd UI
npm run build
npm test
CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node tests/e2e/smoke.mjs

# ฝั่ง Raspberry Pi & Protocol (Python)
cd ..
python3 -m pytest TestTools/test_protocol.py TestTools/test_health.py -v
cd Robot/RaspberryPi && python3 -m unittest discover -s tests -v
```
