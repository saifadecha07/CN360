// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import { lang, setLang, tr, onLang, _resetLang } from "../src/app/i18n";

describe("i18n", () => {
  beforeEach(() => { _resetLang("en"); localStorage.clear(); });

  it("defaults to English and picks strings by language", () => {
    expect(lang()).toBe("en");
    expect(tr("Camera", "กล้อง")).toBe("Camera");
    setLang("th");
    expect(tr("Camera", "กล้อง")).toBe("กล้อง");
    expect(document.documentElement.lang).toBe("th");
  });

  it("remembers the choice and notifies listeners once per change", () => {
    const seen: string[] = [];
    onLang((l) => seen.push(l));
    setLang("th");
    setLang("th");
    setLang("en");
    expect(seen).toEqual(["th", "en"]);
    expect(localStorage.getItem("veil.lang")).toBe("en");
  });

  it("still switches when storage is blocked", () => {
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    setLang("th");
    expect(lang()).toBe("th");
    spy.mockRestore();
  });
});
