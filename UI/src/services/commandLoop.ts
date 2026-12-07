/**
 * 20 Hz command loop.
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

// Estimated degrees per second at full gear-1 command. The Pi reports command
// acknowledgements, but no wheel odometry or measured base heading.
const GEAR_ONE_TURN_RATE = 90;
const HEADING_TOLERANCE = 2;

export class CommandLoop {
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastLight: number;
  private lastLightAt = 0;
  private lightSent = false;
  private wasArmed = false;
  private estimatedYaw = 0;
  private turnRate = 0;
  private lastTurnAt: number | null = null;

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
    this.turnRate = 0;
    this.lastTurnAt = null;
    const c = this.store.state.control;
    if (stopViewFollowing || c.driveArmed) this.estimatedYaw = 0;
    if (c.driveArmed || c.headLink || this.wasArmed) {
      this.store.patch("control", {
        driveArmed: false,
        headLink: !stopViewFollowing && c.headLink,
        head: c.driveArmed ? { ...c.head, yaw: 0 } : c.head,
        drive: { linear: 0, angular: 0, strafe: 0 },
      });
      this.emit(encodeDrive(this.link.seq.next(), { linear: 0, angular: 0, speedMode: 1 }));
      this.wasArmed = false;
    }
  }

  /** Exposed for tests. */
  tick(now = Date.now()): void {
    if (!this.link.connected) return;
    const c = this.store.state.control;
    const hardware = this.store.state.health.hardware;
    const followsHead = c.headLink && !c.driveArmed;
    if (this.lastTurnAt !== null) {
      // Past 300 ms without commands, the Pi watchdog stops driving.
      this.estimatedYaw += this.turnRate * clamp((now - this.lastTurnAt) / 1000, 0, 0.3);
    }
    this.lastTurnAt = now;
    this.turnRate = 0;

    if (followsHead && hardware?.pantilt !== false) {
      this.emit(encodeHead(this.link.seq.next(), { yaw: 0, pitch: c.head.pitch, roll: 0 }));
    }

    if (hardware?.drive === false) {
      if (c.driveArmed || this.wasArmed) this.disarm(false);
    } else if (c.driveArmed || c.headLink) {
      this.wasArmed = true;
      // Head yaw is a position target. A held pose makes a finite turn.
      const turnError = followsHead ? c.head.yaw - this.estimatedYaw : 0;
      const rate = GEAR_ONE_TURN_RATE * c.speedMode;
      const headTurn = Math.abs(turnError) <= HEADING_TOLERANCE ? 0
        : Math.sign(turnError) * clamp(Math.abs(turnError) * 4 / rate, 0.22, 0.8);
      const drive = c.driveArmed ? c.drive : { linear: 0, angular: 0, strafe: 0 };
      const angular = clamp(drive.angular || headTurn, -1, 1);
      const linear = Math.abs(angular) > 0.01 ? 0 : drive.linear;
      this.emit(encodeDrive(this.link.seq.next(), { linear, angular, strafe: 0, speedMode: c.speedMode }));
      if (followsHead) this.turnRate = angular * rate;
    } else if (this.wasArmed) {
      this.disarm();
    }

    const level = sentLevel(c);
    if (hardware?.light !== false && (level !== this.lastLight || (this.lightSent && now - this.lastLightAt >= 1000))) {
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
