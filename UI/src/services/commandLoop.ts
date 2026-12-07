/**
 * 20 Hz command loop (plan.md Phase 2).
 * - HEAD is sent every tick only while the head link is enabled.
 * - DRIVE is sent for armed driving or view-following base rotation. When both are off we stop
 *   sending, so the Pi's 300 ms failsafe halts the motors; we also send one
 *   explicit zero DRIVE on disarm.
 * - LIGHT is sent on change and then refreshed once per second. Nothing is sent
 *   until the operator first changes lighting, so connecting never overrides
 *   the robot's own light state.
 */
import { encodeDrive, encodeHead, encodeLight, SEND_RATE_HZ, clamp } from "./protocol";
import type { Store } from "../app/store";
import type { RobotLink } from "./transport";

export class CommandLoop {
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastLight: number;
  private lastLightAt = 0;
  private lightSent = false;
  private wasArmed = false;

  constructor(private store: Store, private link: RobotLink) {
    this.lastLight = sentLevel(store.state.control); // baseline: operator hasn't touched lights
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), 1000 / SEND_RATE_HZ);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.disarm();
  }

  disarm(stopViewFollowing = true): void {
    if (this.store.state.control.driveArmed || this.store.state.control.headLink || this.wasArmed) {
      this.store.patch("control", { driveArmed: false, headLink: stopViewFollowing ? false : this.store.state.control.headLink, drive: { linear: 0, angular: 0, strafe: 0 } });
      this.emit(encodeDrive(this.link.seq.next(), { linear: 0, angular: 0, speedMode: 1 }));
      this.wasArmed = false;
    }
  }

  /** Exposed for tests. */
  tick(now = Date.now()): void {
    if (!this.link.connected) return;
    const c = this.store.state.control;

    if (c.headLink) this.emit(encodeHead(this.link.seq.next(), { ...c.head, yaw: 0 }));

    if (c.driveArmed || c.headLink) {
      this.wasArmed = true;
      // Yaw acts as a turn-rate control. The base can keep turning through 360°.
      // View following authorizes base yaw. Translation still requires Drive armed.
      const yaw = c.headLink ? c.head.yaw : 0;
      const headTurn = Math.abs(yaw) <= 8 ? 0 : Math.sign(yaw) * Math.min(0.8, (Math.abs(yaw) - 8) / 37 * 0.8);
      const drive = c.driveArmed ? c.drive : { linear: 0, angular: 0, strafe: 0 };
      const angular = headTurn || drive.angular;
      const linear = Math.abs(angular) > 0.01 ? 0 : drive.linear;
      this.emit(encodeDrive(this.link.seq.next(), { linear, angular: clamp(angular, -1, 1), strafe: 0, speedMode: c.speedMode }));
    } else if (this.wasArmed) {
      this.disarm();
    }

    const level = sentLevel(c);
    if (level !== this.lastLight || (this.lightSent && now - this.lastLightAt >= 1000)) {
      this.emit(encodeLight(this.link.seq.next(), { level }));
      this.lastLight = level;
      this.lastLightAt = now;
      this.lightSent = true;
    }
  }

  private emit(line: string): void {
    if (this.link.send(line)) this.store.patch("telemetry", { sentSeq: this.link.seq.current });
  }
}

const sentLevel = (c: { lightOn: boolean; lightLevel: number }) => (c.lightOn ? Math.round(c.lightLevel) : 0);
