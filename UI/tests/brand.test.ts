// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { mascotSVG, mascot, setMascot, MASCOT_POSES, MASCOT_VIEWS } from "../src/brand/mascot";
import { PATTERNS, patternSVG, patternUrl, installPatterns } from "../src/brand/patterns";
import { iconSVG } from "../src/brand/icons";
import { veilMarkSVG } from "../src/brand/logo";

const parse = (svg: string) => {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  expect(doc.querySelector("parsererror")).toBeNull();
  return doc.documentElement;
};

describe("Lom (mascot)", () => {
  it("renders every pose in every view as well-formed SVG", () => {
    for (const view of MASCOT_VIEWS) for (const pose of MASCOT_POSES) {
      const el = parse(mascotSVG({ pose, view }));
      expect(el.getAttribute("viewBox")).toBe("0 0 200 240");
    }
  });

  it("gives each drawing its own ids so many can share a page", () => {
    const ids = (svg: string) => [...svg.matchAll(/id="([^"]+)"/g)].map((m) => m[1]);
    const a = ids(mascotSVG()), b = ids(mascotSVG());
    expect(a.length).toBeGreaterThan(3);
    expect(a.filter((x) => b.includes(x))).toEqual([]);
  });

  it("only references ids it defines", () => {
    const svg = mascotSVG({ pose: "success", scarf: "indigo" });
    const defined = new Set([...svg.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
    for (const [, ref] of svg.matchAll(/url\(#([^)]+)\)/g)) expect(defined.has(ref)).toBe(true);
  });

  it("is decorative unless titled, and escapes the title", () => {
    expect(parse(mascotSVG()).getAttribute("aria-hidden")).toBe("true");
    const el = parse(mascotSVG({ title: 'Lom <says> "hi" & waves' }));
    expect(el.getAttribute("role")).toBe("img");
    expect(el.querySelector("title")?.textContent).toBe('Lom <says> "hi" & waves');
  });

  it("only redraws when something changes", () => {
    const el = mascot({ pose: "idle" });
    const first = el.innerHTML;
    setMascot(el, { pose: "idle" });
    expect(el.innerHTML).toBe(first);
    setMascot(el, { pose: "warn" });
    expect(el.className).toContain("mascot--warn");
    expect(el.innerHTML).not.toBe(first);
  });
});

describe("patterns, icons, mark", () => {
  it("draws every pattern as a valid tile and exposes CSS variables", () => {
    for (const p of PATTERNS) {
      parse(patternSVG(p, "#000"));
      expect(patternUrl(p, "#fff")).toMatch(/^url\("data:image\/svg\+xml,/);
    }
    installPatterns(document.documentElement);
    expect(document.documentElement.style.getPropertyValue("--pat-prajam-dark")).toContain("data:image/svg+xml");
  });

  it("draws icons and the mark as hidden, well-formed SVG", () => {
    for (const s of [iconSVG("command"), iconSVG("stop", 16), veilMarkSVG()]) {
      expect(parse(s).getAttribute("aria-hidden")).toBe("true");
    }
  });
});
