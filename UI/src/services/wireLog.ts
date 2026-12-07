/**
 * In-memory ring buffer of protocol lines, for the test bench only.
 * Every line is the exact ASCII frame that went over the WebSocket, so the
 * operator can compare what VEIL sent with what the robot answered.
 * Nothing here is persisted and nothing leaves the browser.
 */

export type WireDirection = "tx" | "rx" | "info";

export interface WireEntry {
  /** Monotonic id, so the UI can tell new entries from old ones. */
  id: number;
  dir: WireDirection;
  text: string;
  at: number;
}

export class WireLog {
  private items: WireEntry[] = [];
  private nextId = 0;
  private listeners = new Set<() => void>();

  constructor(private readonly limit = 200) {}

  push(dir: WireDirection, text: string, at = Date.now()): void {
    this.items.push({ id: ++this.nextId, dir, text, at });
    if (this.items.length > this.limit) this.items.splice(0, this.items.length - this.limit);
    this.listeners.forEach((l) => l());
  }

  recent(count = 40): WireEntry[] {
    return this.items.slice(-count);
  }

  clear(): void {
    this.items = [];
    this.listeners.forEach((l) => l());
  }

  subscribe(l: () => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

/** App-wide log. Populated by RobotLink.send() and RobotLink's onmessage. */
export const wireLog = new WireLog();
