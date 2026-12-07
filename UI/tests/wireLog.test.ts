import { describe, expect, it } from "vitest";
import { WireLog } from "../src/services/wireLog";

describe("WireLog", () => {
  it("keeps only the newest entries", () => {
    const log = new WireLog(3);
    log.push("tx", "DRIVE,1,0,0,1");
    log.push("rx", "STATUS,1,8.2,1");
    log.push("info", "link open");
    log.push("tx", "DRIVE,2,0,0,1");
    expect(log.recent().map((e) => e.text)).toEqual([
      "STATUS,1,8.2,1", "link open", "DRIVE,2,0,0,1",
    ]);
    expect(log.recent(2)).toHaveLength(2);
  });

  it("notifies subscribers and clears", () => {
    const log = new WireLog(10);
    let calls = 0;
    const unsub = log.subscribe(() => { calls += 1; });
    log.push("tx", "HEAD,1,0,0,0");
    expect(calls).toBe(1);
    log.clear();
    expect(log.recent()).toEqual([]);
    expect(calls).toBe(2);
    unsub();
    log.push("tx", "LIGHT,2,0,0");
    expect(calls).toBe(2);
  });
});
