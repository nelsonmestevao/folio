import { describe, expect, test } from "bun:test";

import { fromType, fullSettings, PAPER_ORDER, PAPER_TYPES, resolvePaper } from "./paper.ts";

const TONED = "#e6d3ac"; // an old book's page, scanned

describe("resolvePaper", () => {
  test("book wove at its own values is the paper Folio always had", () => {
    const r = resolvePaper({ type: "wove" });
    expect(r.isBase).toBe(true);
    expect(r.caliper).toBeCloseTo(164, 6);
    expect(r.calRel).toBeCloseTo(1, 6);
    expect(r.flex).toBeCloseTo(1, 6);
    for (const way of Object.values(r.phys)) expect(way).toBeCloseTo(1, 6);
    expect("#" + r.tint.getHexString()).toBe("#e9e8e4");
    expect(r.transmit).toBeCloseTo(0.34, 6);
    expect(r.roughness).toBe(0.86);
    expect(r.showThrough).toBeCloseTo(0.0549, 3);
  });

  test("no paper, and one it doesn't know, are book wove", () => {
    expect(resolvePaper(null).isBase).toBe(true);
    expect(resolvePaper({ type: "slate" }).type).toBe("wove");
  });

  test("a thin sheet is supple, light and lets more through", () => {
    const wove = resolvePaper({ type: "wove" });
    const bible = resolvePaper({ type: "bible" });
    expect(bible.calRel).toBeLessThan(0.3);
    expect(bible.flex).toBeGreaterThan(wove.flex);
    expect(bible.phys.airy).toBeGreaterThan(wove.phys.airy);
    expect(bible.showThrough).toBeGreaterThan(wove.showThrough);
    expect(bible.edge).toBe("gilt");
  });

  test("the switch for a stronger other side makes it stronger", () => {
    const real = resolvePaper({ type: "wove" });
    const strong = resolvePaper({ type: "wove" }, { strong: true });
    expect(strong.showThrough).toBeCloseTo(0.24, 2);
    expect(strong.showThrough).toBeGreaterThan(4 * real.showThrough);
  });

  test("age browns the sheet, and wear takes the greater of what is set and what was read", () => {
    const old = resolvePaper({ type: "news", age: 1, wear: 0.2 }, { lived: 0.6 });
    expect(old.ageTone).toBeCloseTo(1, 6);
    expect(old.tint.b).toBeLessThan(resolvePaper({ type: "news" }).tint.b);
    expect(old.wear).toBe(0.6);
  });

  test("a scan brings its own paper and its own print", () => {
    const r = resolvePaper({ type: "wove" }, { scanTone: TONED });
    expect("#" + r.pagePaper.getHexString()).toBe(TONED);
    expect(r.press).toBeNull();
    const white = resolvePaper({ type: "wove" }, { scanTone: "#ffffff" });
    expect(white.pagePaper.getHexString()).toBe("ffffff");
    expect(white.press).not.toBeNull();
  });

  test("a book printed from type has its letters pressed in, unless the paper is always printed so", () => {
    expect(resolvePaper({ type: "wove" }).print[3]).toBe(0);
    expect(resolvePaper({ type: "wove" }, { type: true }).print[3]).toBe(0.003);
    expect(resolvePaper({ type: "laid" }).print[3]).toBe(0.005);
  });

  test("what isn't paper has a colour of its own, and only that", () => {
    expect(resolvePaper({ type: "wove" }).skin).toBeNull();
    const indigo = resolvePaper({ type: "indigo" });
    expect(indigo.skin).toEqual([1, 0, 0, 1]);
    expect(indigo.skinMean).toBe("#2c385e");
    expect(indigo.showThrough).toBe(0);
  });

  test("every paper gives numbers, at both ends of every slider", () => {
    for (const type of Object.keys(PAPER_TYPES))
      for (const v of [0, 1]) {
        const gsm = v ? 300 : 20;
        const r = resolvePaper({
          type,
          gsm,
          surface: v,
          sheen: v,
          shade: v,
          age: v,
          wear: v,
          v: 2,
        });
        const all = [r.caliper, r.opacity, r.flex, r.showThrough, r.transmit, r.relief, r.swell]
          .concat(Object.values(r.phys), r.tint.toArray(), r.edgeColor.toArray(), r.print, r.ink)
          .concat(r.through, r.roughness, r.cockleK, r.ageTone, r.foxK);
        expect({ type, v, not: all.filter((n) => !Number.isFinite(n)) }).toEqual({
          type,
          v,
          not: [],
        });
      }
  });
});

describe("fullSettings", () => {
  test("fills in what is missing from the type, and keeps to the sliders", () => {
    for (const type of PAPER_ORDER)
      expect(fullSettings({ type })).toMatchObject({
        v: 2,
        type,
        gsm: PAPER_TYPES[type].gsm,
        age: 0,
      });
    expect(fullSettings({ type: "wove", gsm: 900, v: 2, wear: -1 })).toMatchObject({
      gsm: 300,
      wear: 0,
    });
  });

  test("a weight from before the change stays as thick as it was", () => {
    expect(fullSettings({ type: "wove", gsm: 80 }).gsm).toBe(100);
    expect(fullSettings({ type: "wove", gsm: 80, v: 2 }).gsm).toBe(80);
  });
});

describe("fromType", () => {
  test("a scan on toned paper was printed from type", () => {
    expect(fromType({ pageTone: TONED, title: "Flatland" })).toBe(true);
    expect(fromType({ pageTone: TONED, title: "Flatland (1884)" })).toBe(true);
  });

  test("unless its title or its file says it is from after 1960", () => {
    expect(fromType({ pageTone: TONED, title: "Flatland 1960" })).toBe(true);
    expect(fromType({ pageTone: TONED, title: "Flatland", fileName: "flatland-1975.pdf" })).toBe(
      false,
    );
    // the first edition's year counts
    expect(fromType({ pageTone: TONED, title: "Flatland, 1884, printed 1975" })).toBe(true);
  });

  test("a white page or none is not", () => {
    expect(fromType({ pageTone: "#ffffff", title: "Flatland 1884" })).toBe(false);
    expect(fromType({ pageTone: null, title: "Flatland 1884" })).toBe(false);
    expect(fromType(null)).toBe(false);
  });
});
