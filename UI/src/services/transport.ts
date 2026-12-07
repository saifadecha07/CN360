/**
 * WebSocket link to the Raspberry Pi (/ws).
 * - Auto-reconnect with exponential backoff (1s → 10s), only while started. Backoff resets only once
 *   the robot actually talks to us (HELLO/STATUS), so a server that accepts and immediately refuses
 *   (another operator, close 1013) is not hammered every second.
 * - One operator at a time: 1013 = another tab/device holds control (keep retrying slowly, take over
 *   when it leaves); 4001 = another tab took control from us (stop retrying until the operator acts).
 *   takeOver() reconnects once with ?takeover=1.
 * - Never queues commands while disconnected: a stale DRIVE must not be replayed.
 * - Feeds STATUS / HELLO into the store.
 */
import { parseInbound, SeqCounter } from "./protocol";
import { wireLog } from "./wireLog";
import type { Store } from "../app/store";

type WSCtor = new (url: string, protocols?: string | string[]) => WebSocket;

export class RobotLink {
  readonly seq = new SeqCounter();
  private ws: WebSocket | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private running = false;
  private takeoverNext = false;

  constructor(
    private store: Store,
    private url: string,
    private WS: WSCtor = WebSocket,
    private protocols: string[] = [],
  ) {}

  get connected(): boolean { return this.ws?.readyState === 1; }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.attempt = 0;
    this.open();
  }

  stop(): void {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) { ws.onclose = null; ws.onerror = null; ws.onmessage = null; ws.close(); }
    this.store.patch("link", { state: "disconnected", error: null, attempt: 0, source: "unverified", refusal: null });
  }

  /** Ask the robot to hand control of this tab over from whoever holds it. The robot stops the wheels first. */
  takeOver(): void {
    this.stop();
    this.takeoverNext = true;
    this.start();
  }

  /** Reconnect now (user-initiated retry), resetting backoff. */
  retry(): void {
    this.stop();
    this.start();
  }

  /** Send a pre-encoded protocol line. Returns false (and drops it) if not connected. */
  send(line: string): boolean {
    if (!this.connected) return false;
    this.ws!.send(line);
    wireLog.push("tx", line);
    return true;
  }

  private open(): void {
    this.attempt += 1;
    this.store.patch("link", { state: "connecting", url: this.url, attempt: this.attempt, error: null });
    let ws: WebSocket;
    const url = this.takeoverNext ? `${this.url}${this.url.includes("?") ? "&" : "?"}takeover=1` : this.url;
    this.takeoverNext = false;
    try {
      ws = this.protocols.length ? new this.WS(url, this.protocols) : new this.WS(url);
    } catch (e) {
      this.fail(e instanceof Error ? e.message : "Invalid WebSocket URL");
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      wireLog.push("info", `link open · ${this.url}`);
      this.store.patch("link", { state: "connected", error: null, attempt: 0 });
    };
    ws.onmessage = (ev) => {
      const msg = parseInbound(ev.data);
      if (!msg) {
        wireLog.push("info", `ignored malformed frame · ${String(ev.data).slice(0, 80)}`);
        return;
      }
      wireLog.push("rx", String(ev.data));
      if (this.attempt !== 0 || this.store.state.link.refusal) {
        this.attempt = 0; // the robot is talking to us: we are the operator
        this.store.patch("link", { attempt: 0, refusal: null });
      }
      if (msg.type === "STATUS") {
        this.store.patch("telemetry", { batteryV: msg.batteryV, ackSeq: msg.ackSeq, lastStatusAt: Date.now() });
      } else {
        this.store.patch("link", { source: msg.source === "unknown" ? "unverified" : msg.source, serverVersion: msg.version });
      }
    };
    ws.onerror = () => { /* onclose follows with the useful information */ };
    ws.onclose = (ev) => {
      this.ws = null;
      const reason = ev.code === 1006 || !ev.reason ? "Robot server unreachable" : ev.reason;
      wireLog.push("info", `link closed · ${ev.code}${reason ? ` ${reason}` : ""}`);
      const refusal = ev.code === 1013 ? "busy" : ev.code === 4001 ? "taken" : null;
      this.store.patch("link", { refusal });
      // Taken over by another tab: do not grab control back automatically (that would ping-pong).
      if (refusal === "taken") this.running = false;
      this.fail(reason);
    };
  }

  private fail(reason: string): void {
    this.store.patch("link", { state: "error", error: reason, source: "unverified" });
    this.store.patch("telemetry", { lastStatusAt: null });
    if (!this.running) return;
    const delay = Math.min(10_000, 1000 * 2 ** Math.min(this.attempt - 1, 4));
    this.timer = setTimeout(() => this.running && this.open(), delay);
  }
}
