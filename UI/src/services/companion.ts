/**
 * What the companion (Lom) says. A pure function of real app state.
 *
 * Rules:
 *  - Lom only restates facts the rest of the UI already shows (link, video, health,
 *    test results, readiness). It never invents a number, a reading or a status.
 *  - Lom never acts. Suggestions point at a screen; the operator decides.
 *  - Safety wins: a refused link, a robot error or an active drive always beats tips.
 */
import type { AppState } from "../app/store";
import type { MascotPose } from "../brand/mascot";
import type { Capabilities } from "./capabilities";
import { buildChecklist, liveReady } from "./readiness";
import { topProblem } from "./health";

export interface CompanionLine {
  /** Stable id, so screens and tests can tell which situation applies. */
  id: string;
  pose: MascotPose;
  title: string;
  /** Thai title. */
  titleTh: string;
  /** English body. */
  text: string;
  /** Thai body (shown as a secondary line). */
  th: string;
  /** Optional suggested next screen. Navigation only — never a command. */
  action?: { label: string; labelTh: string; href: string };
}

export function companionLine(s: AppState, caps: Capabilities | null, now = Date.now()): CompanionLine {
  const link = s.link;

  if (s.control.driveArmed) {
    return {
      id: "armed", pose: "warn", title: "Driving is armed", titleTh: "ระบบขับเคลื่อนพร้อมทำงาน",
      text: "Wheels will move on your input. Disarm before you look away.",
      th: "ระบบขับเคลื่อนพร้อมทำงาน ปลดการขับก่อนละสายตา",
    };
  }
  if (link.refusal === "busy") {
    return {
      id: "busy", pose: "warn", title: "Someone else has control", titleTh: "มีผู้อื่นควบคุมอยู่",
      text: "Another tab or device holds the robot. You can take over from the top bar; the robot stops its wheels first.",
      th: "มีผู้ควบคุมอื่นใช้งานอยู่ สามารถขอควบคุมแทนได้จากแถบด้านบน",
    };
  }
  if (link.refusal === "taken") {
    return {
      id: "taken", pose: "warn", title: "Control moved elsewhere", titleTh: "การควบคุมย้ายไปที่อื่น",
      text: "Another tab or device took over this robot. Nothing from here reaches it now.",
      th: "การควบคุมถูกย้ายไปยังอุปกรณ์อื่นแล้ว",
    };
  }
  if (link.state === "error") {
    return {
      id: "offline", pose: "warn", title: "I can't reach the robot", titleTh: "ติดต่อหุ่นยนต์ไม่ได้",
      text: `${(link.error ?? "The WebSocket closed").replace(/\.?$/, ".")} Check that the robot is powered and on this network, then reconnect.`,
      th: "ติดต่อหุ่นยนต์ไม่ได้ ตรวจสอบไฟและเครือข่าย แล้วลองเชื่อมต่อใหม่",
      action: { label: "Open test bench", labelTh: "เปิดหน้าทดสอบ", href: "#/test" },
    };
  }
  if (link.state === "connecting" || link.state === "disconnected") {
    return {
      id: "connecting", pose: "think", title: "Looking for the robot…", titleTh: "กำลังค้นหาหุ่นยนต์…",
      text: link.attempt > 1 ? `Still trying (attempt ${link.attempt}).` : "Opening the robot link.",
      th: "กำลังค้นหาหุ่นยนต์…",
    };
  }

  const problem = topProblem(s.health);
  if (problem?.level === "err") {
    return {
      id: "health", pose: "warn", title: "The robot reports a problem", titleTh: "หุ่นยนต์รายงานปัญหา",
      text: problem.text, th: "หุ่นยนต์รายงานปัญหา ดูรายละเอียดในศูนย์ควบคุม",
    };
  }

  const checks = buildChecklist(s, caps, now);
  const { ready, blocking } = liveReady(checks);
  const sim = link.source === "mock";

  if (ready) {
    return {
      id: "ready", pose: "success", title: "Preflight complete", titleTh: "ตรวจสอบก่อนปฏิบัติการครบแล้ว",
      text: sim
        ? "Every required check passed — on a simulated robot. Nothing you do moves real hardware."
        : "Every required check passed. Live operations are open.",
      th: "ตรวจสอบก่อนปฏิบัติการครบแล้ว",
      action: { label: "Go live", labelTh: "เริ่มปฏิบัติการสด", href: "#/immersive?mode=live" },
    };
  }

  const next = blocking[0];
  if (next?.id === "video") {
    return {
      id: "no-video", pose: "explore", title: "The camera isn't here yet", titleTh: "ยังไม่มีภาพจากกล้อง",
      text: `The robot link is up, but no video has arrived. ${(s.video.error ?? "Waiting for the camera stream").replace(/\.?$/, ".")}`,
      th: "เชื่อมต่อหุ่นยนต์แล้ว แต่ยังไม่มีภาพจากกล้อง",
      action: { label: "Open camera", labelTh: "เปิดกล้อง", href: "#/watch" },
    };
  }
  if (next?.id === "pantilt") {
    return {
      id: "pantilt", pose: "think", title: "Next: check the camera head", titleTh: "ขั้นต่อไป: ทดสอบหัวกล้อง",
      text: "Run the pan/tilt sweep in Device Explorer and confirm you saw it move.",
      th: "ขั้นต่อไป: ทดสอบการหมุนกล้องใน Device Explorer",
      action: { label: "Open Device Explorer", labelTh: "เปิดสำรวจอุปกรณ์", href: "#/lobby" },
    };
  }
  if (next?.id === "telemetry") {
    return {
      id: "telemetry", pose: "think", title: "Waiting for telemetry", titleTh: "รอข้อมูลสถานะ",
      text: "Connected, but no recent STATUS from the robot.",
      th: "เชื่อมต่อแล้ว แต่ยังไม่ได้รับสถานะจากหุ่นยนต์",
    };
  }
  if (problem) {
    return { id: "health-warn", pose: "warn", title: "Worth a look", titleTh: "ควรตรวจสอบ", text: problem.text, th: "มีข้อควรตรวจสอบจากหุ่นยนต์" };
  }
  return {
    id: sim ? "simulated" : "online", pose: "welcome",
    title: sim ? "Connected to a simulated robot" : "Robot online",
    titleTh: sim ? "เชื่อมต่อหุ่นยนต์จำลองแล้ว" : "หุ่นยนต์ออนไลน์",
    text: sim ? "This is the mock robot. Commands are real protocol frames, but no hardware moves." : "The robot answered and identified itself as hardware.",
    th: sim ? "เชื่อมต่อกับหุ่นยนต์จำลอง ไม่มีฮาร์ดแวร์จริงเคลื่อนที่" : "หุ่นยนต์ออนไลน์",
    action: { label: "Open Device Explorer", labelTh: "เปิดสำรวจอุปกรณ์", href: "#/lobby" },
  };
}
