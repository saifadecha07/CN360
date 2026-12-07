/** Minimal observable store. One app-wide state object, shallow-merged updates. */

export type LinkState = "disconnected" | "connecting" | "connected" | "error";
/** offline = the server is reachable but no camera is publishing; unauthorized = remote mode, sign-in needed. */
export type VideoState = "idle" | "connecting" | "live" | "reconnecting" | "offline" | "unauthorized" | "unavailable" | "error";
export type RobotSource = "unverified" | "mock" | "hardware";
/** Why the robot refused this tab: busy = another operator holds control (1013); taken = another tab took over (4001). */
export type LinkRefusal = "busy" | "taken" | null;

export type TestId = "link" | "telemetry" | "video" | "pantilt" | "motors" | "lights";
export type TestStatus = "idle" | "running" | "acknowledged" | "passed" | "failed" | "unavailable";
export interface TestResult { status: TestStatus; detail: string; at?: number }
export interface HealthProblem { level: "err" | "warn"; code: string; text: string }
/** ok = /health answered; unsupported = this robot has no /health (mock, bridge); unreachable = network failure. */
export type HealthState = "unknown" | "ok" | "unsupported" | "unreachable";

export interface AppState {
  link: { state: LinkState; url: string; error: string | null; attempt: number; source: RobotSource; serverVersion: string; refusal: LinkRefusal };
  telemetry: { batteryV: number | null; lastStatusAt: number | null; ackSeq: number | null; sentSeq: number };
  /** attempt = consecutive failed tries; blocked = autoplay refused, needs a tap. */
  video: { state: VideoState; url: string; error: string | null; attempt: number; blocked: boolean };
  control: {
    headLink: boolean;
    driveArmed: boolean;
    speedMode: 1 | 2;
    lightOn: boolean;
    /** Remembered while off, so switching on restores it. */
    lightLevel: number;
    head: { yaw: number; pitch: number; roll: number };
    drive: { linear: number; angular: number; strafe?: number };
  };
  tests: Record<TestId, TestResult>;
  /** Robot self-diagnostics from GET /health (outside Protocol v1). */
  health: {
    state: HealthState;
    at: number | null;
    problems: HealthProblem[];
    power: { now: string[]; sinceBoot: string[] } | null;
    tempC: number | null;
    uptimeS: number | null;
    camera: "up" | "down" | "unknown";
    hardware: { pantilt: boolean; light: boolean; drive: boolean } | null;
  };
}

type Listener = (s: AppState, prev: AppState) => void;

export function initialState(): AppState {
  const idle = (detail: string): TestResult => ({ status: "idle", detail });
  return {
    link: { state: "disconnected", url: "", error: null, attempt: 0, source: "unverified", serverVersion: "", refusal: null },
    telemetry: { batteryV: null, lastStatusAt: null, ackSeq: null, sentSeq: 0 },
    video: { state: "idle", url: "", error: null, attempt: 0, blocked: false },
    control: {
      headLink: false,
      driveArmed: false,
      speedMode: 1,
      lightOn: false,
      lightLevel: 60,
      head: { yaw: 0, pitch: 0, roll: 0 },
      drive: { linear: 0, angular: 0 },
    },
    tests: {
      link: idle("Not checked"),
      telemetry: idle("Waiting for STATUS"),
      video: idle("Not checked"),
      pantilt: idle("Not run"),
      motors: idle("Not run"),
      lights: idle("Not run"),
    },
    health: { state: "unknown", at: null, problems: [], power: null, tempC: null, uptimeS: null, camera: "unknown", hardware: null },
  };
}

export class Store {
  private s: AppState;
  private listeners = new Set<Listener>();
  constructor(s: AppState = initialState()) { this.s = s; }

  get state(): AppState { return this.s; }

  /** Update one top-level slice by shallow merge. */
  patch<K extends keyof AppState>(key: K, value: Partial<AppState[K]>): void {
    const prev = this.s;
    this.s = { ...prev, [key]: { ...prev[key], ...value } };
    this.listeners.forEach((l) => l(this.s, prev));
  }

  setTest(id: TestId, result: TestResult): void {
    this.patch("tests", { [id]: { ...result, at: Date.now() } } as Partial<AppState["tests"]>);
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

export const store = new Store();
