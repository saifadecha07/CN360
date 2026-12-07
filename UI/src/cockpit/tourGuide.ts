/**
 * Guided 3D Cockpit Tour & VR Control Guide state machine.
 * Pure informational guidance — never alters robot safety or drive commands.
 */

export interface TourStop {
  id: string;
  title: string;
  subtitle: string;
  body: string[];
  /** 3D position of the spotlight beacon ring inside the cockpit. */
  beaconPos: [number, number, number];
  beaconRadius: number;
  /** Target desktop simulator camera angles (degrees) to frame this stop. */
  desktopLook: { yaw: number; pitch: number };
}

export const TOUR_STOPS: readonly TourStop[] = [
  {
    id: "station",
    title: "1. CENTRAL OPERATOR STATION",
    subtitle: "โต๊ะควบคุมกลาง · โหมด DRIVE และ VEIL",
    body: [
      "ศูนย์กลางการสั่งการตรงหน้าผู้ควบคุม พร้อมปุ่มสลับโหมด DRIVE / VEIL",
      "DRIVE: มองรอบห้องอิสระ ไม่ส่งคำสั่งหันกล้องไปที่หุ่นยนต์",
      "VEIL: ผสานมุมมองศีรษะกับหุ่นยนต์ (กด B บน VR หรือ R เพื่อ Recenter)",
    ],
    beaconPos: [0, -0.48, -0.92],
    beaconRadius: 0.44,
    desktopLook: { yaw: 0, pitch: -20 },
  },
  {
    id: "main-display",
    title: "2. MAIN PANORAMIC DISPLAY",
    subtitle: "จอโค้งหลัก · ภาพกล้องสดจากหุ่นยนต์",
    body: [
      "แสดงสตรีมกล้อง WebRTC (/cam/whep) แบบเรียลไทม์บนจอโค้งขนาดใหญ่",
      "รองรับ Digital Zoom 1.0×–2.5× โดยไม่บิดเบือน FOV ของแว่น VR",
      "หากต่อ Mock Robot จะแสดงสถานะ SIMULATED · NO VIDEO STREAM อย่างซื่อสัตย์",
    ],
    beaconPos: [0, 0.15, -3.45],
    beaconRadius: 0.95,
    desktopLook: { yaw: 0, pitch: 2 },
  },
  {
    id: "movement-estop",
    title: "3. MOVEMENT CONSOLE & E-STOP",
    subtitle: "ปีกซ้าย · แผงขับเคลื่อน และปุ่มหยุดฉุกเฉิน",
    body: [
      "ปุ่มทิศทาง 3D ↑ ↓ ← → กดค้างเพื่อขับเคลื่อน พร้อมปุ่มสลับ GEAR 1 (50%) / GEAR 2 (100%)",
      "ปุ่มแดง EMERGENCY STOP ตัดกำลังมอเตอร์ทันที (ส่ง DRIVE 0,0,1 + ล็อกระบบ)",
      "หลังหยุดฉุกเฉิน ต้องกดปุ่ม RESET ด้านล่างเพื่อปลดล็อกก่อนขับต่อ",
    ],
    beaconPos: [-0.70, -0.45, -0.66],
    beaconRadius: 0.36,
    desktopLook: { yaw: 34, pitch: -28 },
  },
  {
    id: "left-status",
    title: "4. ROBOT STATUS DISPLAY",
    subtitle: "จอซ้าย · สุขภาพระบบ แบตเตอรี่ และฮาร์ดแวร์",
    body: [
      "แสดงสถานะการเชื่อมต่อ (ONLINE / SIMULATED / UNVERIFIED) จาก HELLO",
      "แสดงแรงดันแบตเตอรี่จาก STATUS, อุณหภูมิ Pi และสถานะ /health",
      "ระบุความสามารถ PAN / TILT จริงของฮาร์ดแวร์โดยไม่คาดเดา",
    ],
    beaconPos: [-2.25, 0.08, -2.28],
    beaconRadius: 0.65,
    desktopLook: { yaw: 44, pitch: 0 },
  },
  {
    id: "right-camera",
    title: "5. CAMERA & LIGHTING CONTROL",
    subtitle: "จอขวาและปีกขวา · ควบคุมมุมกล้อง ซูม และไฟส่องสว่าง",
    body: [
      "ชี้เลเซอร์ VR (Trigger) หรือคลิกเมาส์เพื่อปรับ TILT ↑/↓, RESET, ZOOM และ LIGHT",
      "ปุ่มปีกขวาของโต๊ะจำลองการกดแบบ Physical ให้เอื้อมกดจากท่านั่งได้สะดวก",
      "คำสั่ง LIGHT ส่งไปยัง LED ของ Raspberry Pi โดยตรงผ่าน Protocol v1",
    ],
    beaconPos: [2.25, 0.08, -2.28],
    beaconRadius: 0.65,
    desktopLook: { yaw: -44, pitch: 0 },
  },
  {
    id: "vr-controls",
    title: "6. PICO 4 CONTROLLER MAPPING",
    subtitle: "ผังควบคุมบนมือซ้าย-ขวา สำหรับใช้งานจริงใน VR",
    body: [
      "บีบ Grip ค้าง (Dead-man) + ดัน Thumbstick เพื่อขับเคลื่อนหุ่นยนต์",
      "Trigger: ชี้เลเซอร์กดปุ่ม 3D | X: สลับ DRIVE/VEIL | Y: E-STOP",
      "A (ขวา): เปิด/ปิดไฟ LIGHT | B (ขวา): จัดมุมมองตรงหน้า (Recenter)",
    ],
    beaconPos: [0, -0.32, -1.35],
    beaconRadius: 0.50,
    desktopLook: { yaw: 0, pitch: -13 },
  },
  {
    id: "safety-architecture",
    title: "7. FAILSAFE MATRIX & 360° ROOM",
    subtitle: "จอผนังข้าง · ระบบความปลอดภัย 2 ชั้น และห้องควบคุม 360°",
    body: [
      "ผนังซ้ายแสดง Safety Matrix (20 Hz Command Loop + 300 ms Failsafe)",
      "ผนังขวาแสดง Wire Telemetry (TX/RX Protocol v1) แบบเรียลไทม์",
      "ระบบตัดการส่งคำสั่งอัตโนมัติทันทีเมื่อหลุดการเชื่อมต่อหรือออกจาก VR",
    ],
    beaconPos: [-3.95, 0.14, 0],
    beaconRadius: 0.65,
    desktopLook: { yaw: 86, pitch: 2 },
  },
];

export class TourController {
  private _tourActive = false;
  private _stepIndex = 0;
  private _showControlsGuide = false;
  private listeners = new Set<() => void>();

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    this.listeners.forEach((fn) => fn());
  }

  get tourActive(): boolean { return this._tourActive; }
  get stepIndex(): number { return this._stepIndex; }
  get totalSteps(): number { return TOUR_STOPS.length; }
  get showControlsGuide(): boolean { return this._showControlsGuide; }
  get currentStop(): TourStop | null {
    return this._tourActive ? TOUR_STOPS[this._stepIndex] : null;
  }

  startTour(atStep = 0): void {
    this._tourActive = true;
    this._stepIndex = Math.max(0, Math.min(TOUR_STOPS.length - 1, atStep));
    // Auto-reveal controls diagram when reaching the VR Controller Mapping stop
    if (TOUR_STOPS[this._stepIndex].id === "vr-controls") {
      this._showControlsGuide = true;
    }
    this.notify();
  }

  stopTour(): void {
    if (!this._tourActive) return;
    this._tourActive = false;
    this.notify();
  }

  toggleTour(): void {
    if (this._tourActive) this.stopTour();
    else this.startTour(0);
  }

  nextStep(): void {
    if (!this._tourActive) {
      this.startTour(0);
      return;
    }
    if (this._stepIndex >= TOUR_STOPS.length - 1) {
      this._stepIndex = 0;
    } else {
      this._stepIndex += 1;
    }
    if (TOUR_STOPS[this._stepIndex].id === "vr-controls") {
      this._showControlsGuide = true;
    }
    this.notify();
  }

  prevStep(): void {
    if (!this._tourActive) return;
    this._stepIndex = this._stepIndex <= 0 ? TOUR_STOPS.length - 1 : this._stepIndex - 1;
    if (TOUR_STOPS[this._stepIndex].id === "vr-controls") {
      this._showControlsGuide = true;
    }
    this.notify();
  }

  setControlsGuide(visible: boolean): void {
    if (this._showControlsGuide === visible) return;
    this._showControlsGuide = visible;
    this.notify();
  }

  toggleControlsGuide(): void {
    this.setControlsGuide(!this._showControlsGuide);
  }
}
