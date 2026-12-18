import type { AppState } from "../app/store";
import type { CockpitSnapshot } from "./safetyController";

export type Mood = "happy" | "curious" | "focused" | "thinking" | "concerned" | "alert";
export type Advice = { mood: Mood; title: string; text: string };

export function companionAdvice(s: CockpitSnapshot, state: AppState, decoded: boolean): Advice {
  if (s.estopLatched) return { mood: "alert", title: "หยุดฉุกเฉินแล้ว", text: "ตรวจพื้นที่รอบหุ่นให้ปลอดภัยก่อนกด RESET เพื่อปลดล็อก" };
  if (!s.connected) return { mood: "concerned", title: "ขาดการเชื่อมต่อ", text: "ตรวจเครือข่ายและสถานะ Pi ก่อนกลับมาควบคุม" };
  if (state.health.problems.some(p => p.level === "err"))
    return { mood: "alert", title: "ระบบแจ้งข้อผิดพลาด", text: "ตรวจรายละเอียดในแผงสถานะก่อนขับต่อ" };
  if (s.xrPresenting && s.xrTrackingState === "lost")
    return { mood: "concerned", title: "แว่นติดตามตำแหน่งไม่ได้", text: "หยุดเคลื่อนที่และรอให้แว่นจับตำแหน่งได้อีกครั้ง" };
  if (s.mode === "VEIL") {
    const v = state.video;
    if (v.blocked) return { mood: "curious", title: "กล้องรอให้เปิดภาพ", text: "แตะปุ่มเปิดภาพกล้องเพื่อเริ่มดูสตรีม" };
    if (s.robotSource === "mock") return { mood: "curious", title: "ลองมองผ่านตัวหุ่น", text: "ห้องจำลองไม่มีภาพกล้องจริง ลองสำรวจห้องหรือปรับซูมได้" };
    if (v.state === "connecting" || v.state === "reconnecting" || v.state === "idle" || (v.state === "live" && !decoded))
      return { mood: "thinking", title: "กำลังรอภาพกล้อง", text: "รอให้เห็นภาพรอบหุ่นก่อนเริ่มเคลื่อนที่" };
    if (v.state !== "live") return { mood: "concerned", title: "ยังไม่มีภาพกล้อง", text: "ตรวจสถานะกล้องและการเชื่อมต่อ แล้วลองเปิดภาพอีกครั้ง" };
    return { mood: "focused", title: s.headLinked ? "กำลังติดตามศีรษะ" : "ภาพกล้องพร้อมแล้ว", text: s.headLinked ? "ปล่อยปุ่มติดตามเมื่อต้องการหยุดให้หุ่นตามศีรษะ" : "ใช้ ZOOM เพื่อดูรายละเอียด หรือจัดมุมมองใหม่ด้วย R" };
  }
  if (state.health.hardware?.drive === false)
    return { mood: "concerned", title: "ล้อยังไม่พร้อม", text: "ตรวจการเชื่อมต่อชุดขับเคลื่อนในแผงสถานะ" };
  if (s.driveArmed) return { mood: "focused", title: "กำลังควบคุมล้อ", text: "ปล่อยปุ่มหรือ Grip เพื่อหยุดขับ" };
  return { mood: "happy", title: "พร้อมช่วยขับ", text: "กดปุ่มทิศทางค้างเพื่อขับ ปล่อยเพื่อหยุด หรือเปิดบทเรียนกับผม" };
}
