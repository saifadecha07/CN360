/**
 * Session timeline for the Session Report screen.
 *
 * Records real transitions the store already knows about: link state and robot
 * identity, video state, test results, robot-reported problems, drive arming and
 * the light. Nothing is sampled or estimated, and nothing leaves the browser
 * unless the operator exports it. It lives in memory for this tab only.
 */
import type { AppState, Store, TestId } from "../app/store";

export type SessionKind = "link" | "video" | "test" | "health" | "drive" | "light" | "note";
export type SessionLevel = "info" | "ok" | "warn" | "err";

export interface SessionEvent {
  id: number;
  at: number;
  kind: SessionKind;
  level: SessionLevel;
  text: string;
}

export interface SessionSummary {
  startedAt: number;
  durationMs: number;
  events: number;
  /** Milliseconds the robot link was connected during this session (from link events). */
  connectedMs: number;
  /** Milliseconds video was live (from video events). */
  videoLiveMs: number;
  armedCount: number;
  warnings: number;
  errors: number;
  source: AppState["link"]["source"] | "never connected";
}

const TEST_NAMES: Record<TestId, string> = {
  link: "Robot link", telemetry: "Telemetry", video: "Camera stream",
  pantilt: "Pan / tilt", motors: "Drive motors", lights: "Lighting",
};

export class SessionLog {
  private items: SessionEvent[] = [];
  private nextId = 0;
  private listeners = new Set<() => void>();
  private unsub: (() => void) | null = null;
  readonly startedAt: number;

  constructor(private readonly clock: () => number = Date.now, private readonly limit = 500) {
    this.startedAt = clock();
  }

  /** Start listening to a store. Idempotent. */
  attach(store: Store): void {
    if (this.unsub) return;
    this.unsub = store.subscribe((s, p) => this.observe(s, p));
  }

  detach(): void { this.unsub?.(); this.unsub = null; }

  add(kind: SessionKind, level: SessionLevel, text: string): void {
    this.items.push({ id: ++this.nextId, at: this.clock(), kind, level, text });
    if (this.items.length > this.limit) this.items.splice(0, this.items.length - this.limit);
    this.listeners.forEach((l) => l());
  }

  get events(): readonly SessionEvent[] { return this.items; }

  subscribe(l: () => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  summary(now = this.clock()): SessionSummary {
    let connectedMs = 0, videoLiveMs = 0;
    let linkUp: number | null = null, videoUp: number | null = null;
    let source: SessionSummary["source"] = "never connected";
    for (const e of this.items) {
      if (e.kind === "link") {
        const up = e.text.startsWith("Connected");
        if (up && linkUp === null) linkUp = e.at;
        if (!up && linkUp !== null) { connectedMs += e.at - linkUp; linkUp = null; }
        if (up) source = /simulated/i.test(e.text) ? "mock" : /hardware/i.test(e.text) ? "hardware" : "unverified";
      } else if (e.kind === "video") {
        const up = e.text === "Video live";
        if (up && videoUp === null) videoUp = e.at;
        if (!up && videoUp !== null) { videoLiveMs += e.at - videoUp; videoUp = null; }
      }
    }
    if (linkUp !== null) connectedMs += now - linkUp;
    if (videoUp !== null) videoLiveMs += now - videoUp;
    return {
      startedAt: this.startedAt,
      durationMs: now - this.startedAt,
      events: this.items.length,
      connectedMs,
      videoLiveMs,
      armedCount: this.items.filter((e) => e.kind === "drive" && e.text === "Driving armed").length,
      warnings: this.items.filter((e) => e.level === "warn").length,
      errors: this.items.filter((e) => e.level === "err").length,
      source,
    };
  }

  /** Plain JSON export. Contains only what the timeline shows. */
  toJSON(now = this.clock()): { app: string; summary: SessionSummary; events: SessionEvent[] } {
    return { app: "VEIL session report v1", summary: this.summary(now), events: [...this.items] };
  }

  private observe(s: AppState, p: AppState): void {
    if (s.link.state !== p.link.state || (s.link.state === "connected" && s.link.source !== p.link.source)) {
      if (s.link.state === "connected") {
        const who = s.link.source === "mock" ? "simulated robot" : s.link.source === "hardware" ? "hardware" : "source unverified";
        this.add("link", "ok", `Connected · ${who}${s.link.serverVersion ? ` · ${s.link.serverVersion}` : ""}`);
      } else if (s.link.state === "error") {
        const why = s.link.refusal === "busy" ? "in use elsewhere" : s.link.refusal === "taken" ? "control taken elsewhere" : s.link.error ?? "link error";
        this.add("link", s.link.refusal ? "warn" : "err", `Link lost · ${why}`);
      } else if (p.link.state === "connected") {
        this.add("link", "warn", `Link ${s.link.state}`);
      }
    }
    if (s.video.state !== p.video.state) {
      const v = s.video.state;
      if (v === "live") this.add("video", "ok", "Video live");
      else if (p.video.state === "live" || v === "offline" || v === "error" || v === "unavailable") {
        const text = `Video ${v}${s.video.error ? ` · ${s.video.error}` : ""}`;
        // Retries cycle offline → connecting → offline; log a repeated outcome once, not every attempt.
        const last = [...this.items].reverse().find((e) => e.kind === "video");
        if (last?.text !== text) this.add("video", v === "error" || v === "unavailable" ? "err" : "warn", text);
      }
    }
    for (const id of Object.keys(TEST_NAMES) as TestId[]) {
      if (id === "link" || id === "telemetry" || id === "video") continue; // mirrored from link/video above
      const t = s.tests[id], pt = p.tests[id];
      if (t.status === pt.status) continue;
      if (t.status === "passed") this.add("test", "ok", `${TEST_NAMES[id]} verified by operator`);
      else if (t.status === "failed" || t.status === "unavailable") this.add("test", "err", `${TEST_NAMES[id]} ${t.status} · ${t.detail}`);
      else if (t.status === "acknowledged") this.add("test", "info", `${TEST_NAMES[id]} acknowledged by robot · awaiting operator`);
    }
    if (s.health !== p.health) {
      const before = new Set(p.health.problems.map((x) => x.code));
      for (const prob of s.health.problems) if (!before.has(prob.code)) this.add("health", prob.level, prob.text);
      const now = new Set(s.health.problems.map((x) => x.code));
      for (const prob of p.health.problems) if (!now.has(prob.code)) this.add("health", "ok", `Cleared · ${prob.text}`);
    }
    if (s.control.driveArmed !== p.control.driveArmed) {
      this.add("drive", s.control.driveArmed ? "warn" : "info", s.control.driveArmed ? "Driving armed" : "Driving disarmed");
    }
    if (s.control.lightOn !== p.control.lightOn) this.add("light", "info", `Light ${s.control.lightOn ? "on" : "off"}`);
  }
}
