/**
 * Operator-selected lessons and how-to guides, split by input device.
 * Navigation is shared between the HTML overlay and the in-room XR panel.
 * Keep lesson text space-separated so the XR canvas card can wrap it.
 */
export interface TourStop { id: string; title: string; text: string }
export type TourMode = "DRIVE" | "VEIL";
export type TourDevice = "desktop" | "touch" | "gamepad" | "xr";

export const TOUR_DEVICES: readonly TourDevice[] = ["desktop", "touch", "gamepad", "xr"];

const lessons: Record<TourDevice, Record<TourMode, TourStop[]>> = {
  desktop: {
    DRIVE: [
      { id: "welcome", title: "ยินดีต้อนรับสู่ห้องขับ", text: "โหมด DRIVE คือการนั่งในห้องขับ ภาพกล้องหุ่นอยู่บนจอใหญ่ตรงหน้า กด ถัดไป เพื่อเรียนทีละขั้น" },
      { id: "move", title: "ขับด้วยคีย์บอร์ด", text: "กด W A S D ค้างไว้เพื่อเดินหน้า เลี้ยว และถอยหลัง ปล่อยปุ่มแล้วล้อหยุดทันที" },
      { id: "speed", title: "เลือกความเร็ว", text: "เริ่มที่ GEAR 1 (50%) กด G เพื่อสลับเกียร์ เมื่อแน่ใจว่ารอบหุ่นโล่งแล้ว" },
      { id: "camera", title: "ปรับกล้อง", text: "ลูกศร ขึ้น/ลง เพื่อเงยหรือก้มกล้อง กด C เพื่อตั้งกล้องตรง กด + หรือ − เพื่อซูม" },
      { id: "stop", title: "หยุดให้เป็น", text: "กด X เพื่อหยุดปกติ กด Space หรือ Esc เพื่อหยุดฉุกเฉิน (E-STOP) แล้วกดปลดล็อกเมื่อปลอดภัย" },
      { id: "next", title: "ลองโหมด VEIL", text: "กด 2 เพื่อเป็นหุ่นยนต์ หรือกด H เพื่อดูผังปุ่มทั้งหมด กด ? เพื่อเปิดวิธีใช้งาน" },
    ],
    VEIL: [
      { id: "vision", title: "คุณคือหุ่นยนต์", text: "โหมด VEIL ภาพที่เห็นคือกล้องของหุ่น ฉากไม่หมุน แต่หัวหุ่นจริงจะหันแทน" },
      { id: "look", title: "หันหัวหุ่นด้วยเมาส์", text: "คลิกค้างแล้วลากบนภาพ หัวหุ่นหันได้ซ้ายขวาและก้มเงย ข้างละ 80 องศา" },
      { id: "recenter", title: "กลับมามองตรง", text: "กด R เพื่อจัดมุมมองใหม่ หัวหุ่นจะกลับมาตรงหน้า" },
      { id: "zoom", title: "ดูรายละเอียด", text: "กด + เพื่อซูมเข้า และ − เพื่อซูมออก ใช้ดูป้ายหรือวัตถุเล็ก ๆ" },
      { id: "drive", title: "ขับในโหมด VEIL", text: "กดปุ่ม บังคับล้อ เพื่อเปิดแผงขับ หรือกด W A S D ค้างไว้ได้เลย" },
      { id: "stop", title: "หยุดฉุกเฉิน", text: "Space หรือ Esc คือ E-STOP ใช้ได้ทุกเวลา กด 1 เพื่อกลับห้องขับ" },
    ],
  },
  touch: {
    DRIVE: [
      { id: "welcome", title: "ยินดีต้อนรับ", text: "บนมือถือ ใช้แท็บด้านล่างสลับ กล้อง ขับเคลื่อน และสุขภาพระบบ" },
      { id: "move", title: "ขับด้วยการแตะค้าง", text: "เปิดแท็บ ขับเคลื่อน แล้วแตะลูกศรค้างไว้ ยกนิ้วขึ้นแล้วล้อหยุดทันที" },
      { id: "speed", title: "เลือกความเร็ว", text: "เริ่มที่ GEAR 1 (50%) แตะปุ่ม GEAR เพื่อสลับเมื่อพื้นที่โล่ง" },
      { id: "camera", title: "ปรับกล้อง", text: "แตะ TILT ขึ้น/ลง เพื่อปรับกล้อง ZOOM เพื่อขยาย และลากบนภาพเพื่อมองรอบห้อง" },
      { id: "stop", title: "หยุดให้เป็น", text: "ปุ่ม E-STOP สีแดงหยุดหุ่นทันที ใช้ได้ทุกแท็บ หากหน้าจอดับหรือสลับแอป หุ่นจะหยุดเอง" },
      { id: "next", title: "ลองโหมด VEIL", text: "แตะ VEIL (2) ด้านบนเพื่อเป็นหุ่นยนต์ แตะ ? เพื่อเปิดวิธีใช้งานอีกครั้ง" },
    ],
    VEIL: [
      { id: "vision", title: "คุณคือหุ่นยนต์", text: "ภาพเต็มจอคือกล้องของหุ่น ฉากไม่หมุน แต่หัวหุ่นจริงจะหันแทน" },
      { id: "look", title: "หันหัวหุ่นด้วยนิ้ว", text: "ลากนิ้วบนภาพเพื่อหันหัวหุ่น ซ้ายขวาและก้มเงย ข้างละ 80 องศา" },
      { id: "recenter", title: "กลับมามองตรง", text: "แตะ จัดมุมมองใหม่ เพื่อให้หัวหุ่นกลับมาตรงหน้า" },
      { id: "drive", title: "ขับในโหมด VEIL", text: "แตะแท็บ ขับเคลื่อน แล้วแตะลูกศรค้างไว้ ภาพจะยังเป็นมุมกล้องหุ่น" },
      { id: "stop", title: "หยุดฉุกเฉิน", text: "ปุ่ม E-STOP สีแดงอยู่ด้านล่างเสมอ แตะเพื่อหยุดหุ่นทันที" },
    ],
  },
  gamepad: {
    DRIVE: [
      { id: "welcome", title: "ต่อจอยแล้ว", text: "จอยเกมใช้ได้เมื่อเปิดหน้านี้อยู่ กดปุ่มใดก็ได้บนจอยหนึ่งครั้งถ้าเบราว์เซอร์ยังไม่เห็นจอย" },
      { id: "move", title: "ขับด้วยจอยขวา", text: "โยกจอยขวา ขึ้น/ลง เพื่อเดินหน้าถอยหลัง ซ้าย/ขวา เพื่อเลี้ยว ปล่อยจอยแล้วล้อหยุด" },
      { id: "camera", title: "หันกล้องด้วยจอยซ้าย", text: "โยกจอยซ้ายเพื่อหันกล้อง (pan/tilt) ปล่อยจอยแล้วกล้องกลับมาตรง" },
      { id: "stop", title: "หยุดให้เป็น", text: "จอยไม่มีปุ่ม E-STOP ให้วางมือใกล้คีย์บอร์ด Space หรือปุ่ม E-STOP บนจอเสมอ" },
    ],
    VEIL: [
      { id: "vision", title: "คุณคือหุ่นยนต์", text: "โหมด VEIL ภาพที่เห็นคือกล้องของหุ่น หัวหุ่นจริงหันตามจอย" },
      { id: "look", title: "หันหัวด้วยจอยขวา", text: "โยกจอยขวาเพื่อหันหัวหุ่น ข้างละ 80 องศา ปล่อยจอยแล้วหัวกลับมาตรง" },
      { id: "drive", title: "ขับในโหมด VEIL", text: "จอยใช้หันหัวในโหมดนี้ ถ้าจะขับให้กด W A S D หรือกลับไปโหมด DRIVE" },
      { id: "stop", title: "หยุดฉุกเฉิน", text: "Space หรือ Esc บนคีย์บอร์ด หรือปุ่ม E-STOP บนจอ หยุดหุ่นทันที" },
    ],
  },
  xr: {
    DRIVE: [
      { id: "welcome", title: "ยินดีต้อนรับสู่ห้องขับ VR", text: "ชี้คอนโทรลเลอร์ไปที่ปุ่ม แล้วกดไกปืน (Trigger) เพื่อเลือก ลองกด ถัดไป ตอนนี้" },
      { id: "arm", title: "บีบ Grip ค้างเพื่อขับ", text: "บีบ Grip ข้างใดก็ได้ค้างไว้ ล้อจะขยับเฉพาะตอนบีบเท่านั้น ปล่อยแล้วหยุดทันที" },
      { id: "move", title: "ขับล้อ RoverC", text: "ขณะบีบ Grip โยกจอยซ้ายเพื่อเดินหน้า ถอยหลัง และสไลด์ข้าง โยกจอยขวาซ้าย/ขวาเพื่อหมุนตัว" },
      { id: "camera", title: "ปรับกล้อง", text: "ไม่บีบ Grip แล้วโยกจอยขวา ขึ้น/ลง เพื่อเงยหรือก้มกล้องบนจอห้องขับ" },
      { id: "buttons", title: "ปุ่มลัด", text: "ปุ่ม X สลับโหมด ปุ่ม A เปิดปิดไฟ ปุ่ม B จัดมุมมองใหม่" },
      { id: "stop", title: "หยุดฉุกเฉิน", text: "ปุ่ม Y บนมือซ้ายคือ E-STOP กดได้ทุกเวลา คอนโทรลเลอร์จะสั่นยืนยัน" },
    ],
    VEIL: [
      { id: "vision", title: "คุณคือหุ่นยนต์", text: "ภาพตรงหน้าคือตาของหุ่น ฉากจะไม่หมุนตามหัวคุณ แต่หัวหุ่นจริงจะหันแทน" },
      { id: "follow", title: "หันหัวเหมือนตัวเอง", text: "หันหรือก้มเงยหัวได้ตามสบาย หัวหุ่นหันตามทันที ข้างละ 80 องศา" },
      { id: "pause", title: "พักหัวหุ่น", text: "ชี้แล้วกด PAUSE HEAD เพื่อพักให้หัวหุ่นอยู่นิ่ง กด RESUME HEAD เพื่อหันตามอีกครั้ง" },
      { id: "recenter", title: "ตั้งตรงใหม่", text: "มองตรงไปข้างหน้าแล้วกดปุ่ม B ตำแหน่งนั้นจะเป็นจุดตรงของหัวหุ่น" },
      { id: "drive", title: "ขับขณะเป็นหุ่น", text: "บีบ Grip ค้าง แล้วโยกจอยซ้ายเพื่อเคลื่อนที่ จอยขวาเพื่อหมุนตัว หัวยังหันตามคุณ" },
      { id: "stop", title: "หยุดฉุกเฉิน", text: "ปุ่ม Y คือ E-STOP หากถอดแว่นหรือแว่นหลุดการติดตาม หุ่นจะหยุดเอง" },
    ],
  },
};

export interface DeviceGuide {
  device: TourDevice;
  label: string;
  intro: string;
  setup: string[];
  controls: Array<[action: string, input: string]>;
  tips: string[];
}

/** How-to content shown in the HTML help dialog, one tab per device. */
export const DEVICE_GUIDES: Record<TourDevice, DeviceGuide> = {
  desktop: {
    device: "desktop",
    label: "คอมพิวเตอร์",
    intro: "ใช้คีย์บอร์ดและเมาส์ เหมาะกับการฝึกและทดสอบก่อนใช้แว่น VR",
    setup: [
      "เชื่อมต่อคอมพิวเตอร์กับ Wi-Fi เดียวกับหุ่น แล้วกดเชื่อมต่อในหน้าหลัก",
      "รอให้สถานะมุมขวาบนเป็น เชื่อมต่อแล้ว และภาพกล้องขึ้น",
      "ยกล้อหุ่นให้ลอยจากพื้นในการทดสอบครั้งแรก",
    ],
    controls: [
      ["ขับ (ค้างไว้)", "W / A / S / D หรือปุ่มลูกศรบนจอ"],
      ["สลับเกียร์", "G"],
      ["โหมด DRIVE / VEIL", "1 / 2 หรือ M"],
      ["หันหัวหุ่น (VEIL)", "คลิกค้างแล้วลากบนภาพ"],
      ["ก้ม/เงยกล้อง (DRIVE)", "ลูกศร ↑ / ↓ · C ตั้งตรง"],
      ["ซูม", "+ / −"],
      ["จัดมุมมองใหม่", "R"],
      ["ไฟ ACT บน Pi", "L"],
      ["หยุดปกติ", "X"],
      ["หยุดฉุกเฉิน", "Space หรือ Esc"],
      ["ทัวร์ / ผังปุ่ม VR / วิธีใช้", "T / H / ?"],
    ],
    tips: [
      "ปล่อยปุ่มขับเมื่อไหร่ ล้อหยุดทันที",
      "ถ้าสลับแท็บหรือย่อหน้าต่าง หุ่นจะหยุดเพื่อความปลอดภัย",
    ],
  },
  touch: {
    device: "touch",
    label: "มือถือ / แท็บเล็ต",
    intro: "ใช้นิ้วแตะและลาก เหมาะกับการดูภาพและขับระยะสั้น",
    setup: [
      "ต่อ Wi-Fi เดียวกับหุ่น แล้วเปิดหน้าเว็บของหุ่น",
      "ถ้าภาพกล้องไม่ขึ้น แตะ แตะเพื่อเปิดภาพกล้อง",
      "หมุนจอแนวนอนเพื่อให้เห็นภาพกว้างขึ้น",
    ],
    controls: [
      ["เลือกเครื่องมือ", "แท็บ กล้อง & เสียง / ขับเคลื่อน / สุขภาพระบบ"],
      ["ขับ (ค้างไว้)", "แท็บ ขับเคลื่อน → แตะลูกศรค้าง"],
      ["สลับเกียร์", "ปุ่ม GEAR"],
      ["โหมด DRIVE / VEIL", "ปุ่มด้านบน"],
      ["หันหัวหุ่น (VEIL)", "ลากนิ้วบนภาพ"],
      ["ก้ม/เงยกล้อง (DRIVE)", "TILT ↑ / TILT ↓"],
      ["ซูม", "ZOOM + / ZOOM −"],
      ["หยุดฉุกเฉิน", "ปุ่ม E-STOP สีแดง"],
    ],
    tips: [
      "ยกนิ้วออกจากลูกศรเมื่อไหร่ ล้อหยุดทันที",
      "ถ้าหน้าจอดับหรือสลับแอป หุ่นจะหยุดเอง",
    ],
  },
  gamepad: {
    device: "gamepad",
    label: "จอยเกม",
    intro: "ต่อจอย Xbox / PlayStation ผ่าน USB หรือ Bluetooth กับคอมพิวเตอร์",
    setup: [
      "ต่อจอยกับคอมพิวเตอร์ แล้วกดปุ่มใดก็ได้บนจอยหนึ่งครั้ง",
      "เปิดหน้านี้ค้างไว้ จอยทำงานเฉพาะตอนหน้านี้อยู่ด้านหน้า",
      "วางคีย์บอร์ดไว้ใกล้มือเพื่อกด Space หยุดฉุกเฉิน",
    ],
    controls: [
      ["ขับ (DRIVE)", "จอยขวา: ขึ้น/ลง เดินหน้าถอยหลัง · ซ้าย/ขวา เลี้ยว"],
      ["หันกล้อง (DRIVE)", "จอยซ้าย"],
      ["หันหัวหุ่น (VEIL)", "จอยขวา"],
      ["สลับโหมด", "1 / 2 บนคีย์บอร์ด"],
      ["หยุดฉุกเฉิน", "Space บนคีย์บอร์ด หรือ E-STOP บนจอ"],
    ],
    tips: [
      "ปล่อยจอยแล้วล้อหยุด และกล้องกลับมาตรง",
      "จอยไม่มีปุ่ม E-STOP ของตัวเอง",
    ],
  },
  xr: {
    device: "xr",
    label: "PICO 4 VR",
    intro: "สวมแว่นแล้วเป็นหุ่นยนต์ หัวหุ่นจริงหันตามหัวคุณ",
    setup: [
      "เปิดเว็บของหุ่นด้วยเบราว์เซอร์ในแว่น PICO 4 ผ่าน HTTPS",
      "กด เข้าสู่ VR (PICO 4) แล้วอนุญาตการใช้ VR",
      "ยืนหรือนั่งหันหน้าตรง แล้วกดปุ่ม B เพื่อตั้งจุดตรง",
      "กด สอนใช้งาน บนแผงในห้องเพื่อเริ่มทัวร์ในแว่น",
    ],
    controls: [
      ["เลือกปุ่มในห้อง", "ชี้แล้วกด Trigger (ไกปืน)"],
      ["อนุญาตให้ล้อขยับ", "บีบ Grip ข้างใดก็ได้ค้างไว้"],
      ["เดินหน้า / ถอย / สไลด์ข้าง", "Grip + จอยซ้าย"],
      ["หมุนตัว", "Grip + จอยขวา ซ้าย/ขวา"],
      ["ก้ม/เงยกล้อง (DRIVE)", "จอยขวา ขึ้น/ลง (ไม่บีบ Grip)"],
      ["หันหัวหุ่น (VEIL)", "หันหัวของคุณ (±80°)"],
      ["พัก / ให้หัวหันตามต่อ", "แผง PAUSE HEAD / RESUME HEAD"],
      ["สลับโหมด", "ปุ่ม X"],
      ["เปิด/ปิดไฟ", "ปุ่ม A"],
      ["จัดมุมมองใหม่", "ปุ่ม B"],
      ["หยุดฉุกเฉิน", "ปุ่ม Y"],
    ],
    tips: [
      "ปล่อย Grip เมื่อไหร่ ล้อหยุดทันที",
      "ถอดแว่น ออกจาก VR หรือแว่นหลุดการติดตาม หุ่นจะหยุดเอง",
      "ดูผังปุ่มในแว่นได้จากปุ่ม CONTROLS บนแผงห้องขับ",
    ],
  },
};

export class TourController {
  private mode: TourMode = "DRIVE";
  private _device: TourDevice = "desktop";
  tourActive = false;
  stepIndex = 0;
  showControlsGuide = false;
  private listeners = new Set<() => void>();
  subscribe(fn: () => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private notify() { this.listeners.forEach(fn => fn()); }
  get device(): TourDevice { return this._device; }
  get deviceLabel(): string { return DEVICE_GUIDES[this._device].label; }
  setMode(mode: TourMode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.stepIndex = 0;
    this.notify();
  }
  /** Switching device restarts lessons from step one so the steps match the hardware in hand. */
  setDevice(device: TourDevice) {
    if (this._device === device) return;
    this._device = device;
    this.stepIndex = 0;
    this.notify();
  }
  private get list() { return lessons[this._device][this.mode]; }
  get totalSteps() { return this.list.length; }
  get currentStop() { return this.tourActive ? this.list[this.stepIndex] ?? null : null; }
  startTour(device?: TourDevice) {
    if (device) this._device = device;
    this.stepIndex = 0;
    this.tourActive = true;
    this.notify();
  }
  stopTour() { this.tourActive = false; this.notify(); }
  toggleTour() { if (this.tourActive) this.stopTour(); else this.startTour(); }
  nextStep() {
    if (!this.tourActive) return this.startTour();
    if (this.stepIndex + 1 >= this.totalSteps) return this.stopTour();
    this.stepIndex++;
    this.notify();
  }
  prevStep() { this.stepIndex = Math.max(0, this.stepIndex - 1); this.notify(); }
  setControlsGuide(visible: boolean) { this.showControlsGuide = visible; this.notify(); }
  toggleControlsGuide() { this.setControlsGuide(!this.showControlsGuide); }
}

/** Picks the most likely input device from browser hints; XR wins while presenting. */
export function detectTourDevice(env: {
  xrPresenting?: boolean;
  coarsePointer?: boolean;
  gamepadConnected?: boolean;
}): TourDevice {
  if (env.xrPresenting) return "xr";
  if (env.gamepadConnected) return "gamepad";
  if (env.coarsePointer) return "touch";
  return "desktop";
}
