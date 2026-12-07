/**
 * Which session events deserve a toast. Pure, so the noise rules are testable.
 *
 * Toasts are for changes an operator could miss while looking at the picture:
 * losing or regaining the robot or the video, and robot-reported errors.
 * Routine events (first connect, HELLO identity update, tests, light, arming)
 * stay in the timeline only — arming already has its own banner.
 */
import type { SessionEvent } from "./sessionLog";

export interface Toast { id: number; level: SessionEvent["level"]; title: string; text: string }

export function toastFor(e: SessionEvent, before: readonly SessionEvent[]): Toast | null {
  const prevOfKind = [...before].reverse().find((x) => x.kind === e.kind && x.id !== e.id);
  switch (e.kind) {
    case "link": {
      const up = e.text.startsWith("Connected");
      if (up) {
        // Recovery only: the first connect and HELLO's identity update are not news.
        if (!prevOfKind || prevOfKind.text.startsWith("Connected")) return null;
        return { id: e.id, level: "ok", title: "Robot reconnected", text: e.text };
      }
      return { id: e.id, level: e.level, title: e.level === "err" ? "Robot link lost" : "Robot link changed", text: e.text };
    }
    case "video": {
      if (e.text === "Video live") {
        const lostBefore = before.some((x) => x.kind === "video" && x.text === "Video live" && x.id !== e.id);
        return lostBefore ? { id: e.id, level: "ok", title: "Video is back", text: "The camera stream is live again." } : null;
      }
      // Only a loss of a stream that was live, or a hard error.
      if (prevOfKind?.text === "Video live" || e.level === "err") return { id: e.id, level: e.level, title: "Video interrupted", text: e.text };
      return null;
    }
    case "health":
      if (e.level === "err") return { id: e.id, level: "err", title: "The robot reports a problem", text: e.text };
      if (e.text.startsWith("Cleared")) {
        // Only the clearing of an error is news; a warning going away stays in the timeline.
        const what = e.text.replace(/^Cleared · /, "");
        const wasErr = before.some((x) => x.kind === "health" && x.level === "err" && x.text === what);
        return wasErr ? { id: e.id, level: "ok", title: "Problem cleared", text: what } : null;
      }
      return null;
    default:
      return null;
  }
}
