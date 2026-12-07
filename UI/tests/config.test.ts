import { beforeEach, describe, expect, it } from "vitest";
import { resolveEndpoints } from "../src/services/config";

function locationAt(url: string): Location {
  return new URL(url) as unknown as Location;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
});

describe("resolveEndpoints", () => {
  it("defaults to the page origin", () => {
    const e = resolveEndpoints(locationAt("https://veil.test/#/test"));
    expect(e.wsUrl).toBe("wss://veil.test/ws");
    expect(e.whepUrl).toBe("https://veil.test/cam/whep");
    expect(e.wsProtocols).toEqual([]);
    expect(e.explicit).toBe(false);
  });

  it("uses ?robot= and keeps it for later visits", () => {
    const e = resolveEndpoints(locationAt("https://veil.test/?robot=rover.test:8765#/test"));
    expect(e.wsUrl).toBe("wss://rover.test:8765/ws");
    expect(e.explicit).toBe(true);
    expect(JSON.parse(localStorage.getItem("veil.endpoints")!)).toMatchObject({
      wsUrl: "wss://rover.test:8765/ws",
    });
  });

  it("passes a valid token as a WebSocket subprotocol and strips it from the URL", () => {
    const token = "a".repeat(64);
    const e = resolveEndpoints(locationAt(`https://veil.test/?robot=rover.test&token=${token}#/test`));
    expect(e.wsProtocols).toEqual(["veil-v1", `veil-token.${token}`]);
    expect(e.wsUrl).toBe("wss://rover.test/ws");
    expect(window.location.search).not.toContain("token");
    expect(localStorage.getItem("veil.endpoints")).not.toContain(token);
  });

  it("remembers the token per bridge host in sessionStorage", () => {
    const token = "b".repeat(64);
    resolveEndpoints(locationAt(`https://veil.test/?robot=rover.test&token=${token}`));
    const again = resolveEndpoints(locationAt("https://veil.test/?robot=rover.test#/test"));
    expect(again.wsProtocols).toEqual(["veil-v1", `veil-token.${token}`]);

    const other = resolveEndpoints(locationAt("https://veil.test/?robot=other.test#/test"));
    expect(other.wsProtocols).toEqual([]);
  });

  it("ignores a token that would break the subprotocol header", () => {
    const e = resolveEndpoints(locationAt("https://veil.test/?robot=rover.test&token=bad%20token"));
    expect(e.wsProtocols).toEqual([]);
  });
});
