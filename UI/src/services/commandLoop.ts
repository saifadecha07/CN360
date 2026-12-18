/**
 * 20 Hz command loop.
 * - HEAD is sent every tick while the head link is enabled. Yaw drives the pan
 *   servo and pitch drives the tilt servo (both ±80°). Head motion never
 *   turns the RoverC base.
 * - DRIVE is sent every tick only while armed (desktop hold or the XR grip
 *   dead-man). When it stops we send one explicit zero DRIVE; after that the
 *   Pi's 300 ms failsafe keeps the motors halted.
 * - LIGHT is sent on change and then refreshed once per second. Nothing is sent
 *   until the operator first changes lighting, so connecting never overrides
 *   the robot's own light state.
 */
import { encodeDrive, encodeHead, encodeLight, SEND_RATE_HZ, FAILSAFE_MS } from "./protocol";
import type { Store } from "../app/store";
import type { RobotLink } from "./transport";

export class CommandLoop {
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastLight: number;
  private lastLightAt = 0;
  private lightSent = false;
  private wasArmed = false;
  private headLeaseUntil: number | null = null;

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

  /** Head follow must be refreshed by fresh render frames, or it disengages. */
  refreshHeadLease(): void {
    this.headLeaseUntil = performance.now() + FAILSAFE_MS;
  }

  /**
   * Stop the chassis. With `stopHeadFollow` (default) the head link is also
   * dropped; pass false to release only the drive dead-man and keep looking.
   */
  disarm(stopHeadFollow = true): void {
    if (stopHeadFollow) this.headLeaseUntil = null;
    const c = this.store.state.control;
    const dropHead = stopHeadFollow && c.headLink;
    if (c.driveArmed || dropHead || this.wasArmed) {
      this.store.patch("control", {
        driveArmed: false,
        headLink: c.headLink && !stopHeadFollow,
        drive: { linear: 0, angular: 0, strafe: 0 },
      });
    }
    if (c.driveArmed || this.wasArmed) {
      this.emit(encodeDrive(this.link.seq.next(), { linear: 0, angular: 0, speedMode: 1 }));
      this.wasArmed = false;
    }
  }

  /** Exposed for tests. */
  tick(now = Date.now()): void {
    if (!this.link.connected) return;
    if (this.headLeaseUntil !== null && performance.now() >= this.headLeaseUntil) this.disarm();
    const c = this.store.state.control;
    const hardware = this.store.state.health.hardware;

    if (c.headLink && hardware?.pantilt !== false) {
      this.emit(encodeHead(this.link.seq.next(), { yaw: c.head.yaw, pitch: c.head.pitch, roll: 0 }));
    }

    if (hardware?.drive === false) {
      if (c.driveArmed || this.wasArmed) this.disarm(false);
    } else if (c.driveArmed) {
      this.wasArmed = true;
      // Mecanum mixing happens on the Pi/RoverC. Preserve all three axes so
      // the operator can drive a curve or strafe while turning.
      this.emit(encodeDrive(this.link.seq.next(), {
        linear: c.drive.linear,
        angular: c.drive.angular,
        strafe: c.drive.strafe,
        speedMode: c.speedMode,
      }));
    } else if (this.wasArmed) {
      this.disarm(false);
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
