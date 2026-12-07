import { describe, it, expect } from "vitest";
import { Store } from "../src/app/store";
import { SessionLog } from "../src/services/sessionLog";
import { toastFor } from "../src/services/notifications";

function run(steps: (store: Store) => void) {
  const store = new Store();
  const log = new SessionLog(() => 0);
  log.attach(store);
  steps(store);
  const ev = log.events;
  return ev.map((e, i) => toastFor(e, ev.slice(0, i))).filter(Boolean).map((t) => t!.title);
}

describe("toastFor", () => {
  it("stays quiet on the first connect and the HELLO identity update", () => {
    expect(run((s) => {
      s.patch("link", { state: "connected" });
      s.patch("link", { source: "hardware" });
    })).toEqual([]);
  });

  it("announces a lost link and its recovery", () => {
    expect(run((s) => {
      s.patch("link", { state: "connected", source: "hardware" });
      s.patch("link", { state: "error", error: "closed" });
      s.patch("link", { state: "connecting" });
      s.patch("link", { state: "connected" });
    })).toEqual(["Robot link lost", "Robot reconnected"]);
  });

  it("announces video only when a live stream drops or comes back", () => {
    expect(run((s) => {
      s.patch("video", { state: "offline" });       // never live: timeline only
      s.patch("video", { state: "live" });          // first live: not news
      s.patch("video", { state: "reconnecting" });  // lost
      s.patch("video", { state: "live" });          // back
    })).toEqual(["Video interrupted", "Video is back"]);
  });

  it("announces robot errors and their clearing, not warnings or routine events", () => {
    expect(run((s) => {
      s.patch("health", { state: "ok", problems: [{ level: "warn", code: "hot", text: "Warm" }] });
      s.patch("health", { problems: [{ level: "err", code: "uv", text: "Under-voltage now" }] });
      s.patch("health", { problems: [] });
      s.patch("control", { driveArmed: true, lightOn: true });
      s.setTest("pantilt", { status: "passed", detail: "ok" });
    })).toEqual(["The robot reports a problem", "Problem cleared"]);
  });
});
