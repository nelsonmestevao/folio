import { afterEach, describe, expect, test } from "bun:test";

import {
  bindingKind,
  bindingMaps,
  BINDINGS,
  defaultBinding,
  setDefaultBinding,
} from "./binding.ts";
import { chooseLook, clothify, CLOTHS, hexToRgb, luminance, rgbToHex } from "./textures.ts";

const real = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
/** A browser's store, or one that throws, as a browser's does when it is switched off. */
function store(kept: Record<string, string> | null) {
  const no = () => {
    throw new Error("no store");
  };
  const value = kept
    ? {
        getItem: (k: string) => kept[k] ?? null,
        setItem: (k: string, v: string) => {
          kept[k] = v;
        },
      }
    : { getItem: no, setItem: no };
  Object.defineProperty(globalThis, "localStorage", { value, configurable: true });
}
afterEach(() => {
  if (real) Object.defineProperty(globalThis, "localStorage", real);
  else Reflect.deleteProperty(globalThis, "localStorage");
});

describe("chooseLook", () => {
  test("the same book always looks the same", () => {
    expect(chooseLook("a1", "Flatland")).toEqual(chooseLook("a1", "Flatland"));
  });

  test("without a cover of its own it gets one of the cloths and a stamped title", () => {
    const titles = Array.from({ length: 60 }, (_, i) => `Book ${i}`);
    const looks = titles.map((t, i) =>
      chooseLook(`id${i}`, t, { designed: false, edge: "#123456" }),
    );
    for (const l of looks) {
      expect(CLOTHS).toContain(l.cloth);
      expect(l.coverMode).toBe("cloth");
    }
    expect(new Set(looks.map((l) => l.cloth)).size).toBeGreaterThan(8);
    expect(new Set(looks.map((l) => l.motif)).size).toBe(5);
  });

  test("a designed cover gives the cloth its edge's colour, or else its main one", () => {
    const edge = chooseLook("a1", "Flatland", {
      designed: true,
      edge: "#2050c0",
      dominant: "#c02020",
    });
    expect(edge).toMatchObject({ coverMode: "image", cloth: clothify("#2050c0") });
    const main = chooseLook("a1", "Flatland", { designed: true, edge: null, dominant: "#c02020" });
    expect(main.cloth).toBe(clothify("#c02020"));
    const none = chooseLook("a1", "Flatland", { designed: true, edge: null, dominant: null });
    expect(none.coverMode).toBe("image");
    expect(CLOTHS).toContain(none.cloth);
  });

  test("foil on a dark cloth is light, ink on a light one dark", () => {
    const on = (edge: string) => chooseLook("a1", "Flatland", { designed: true, edge });
    const dark = on("#101830");
    const light = on("#e8e0d0");
    expect(luminance(dark.accent)).toBeGreaterThan(luminance(dark.cloth));
    expect(luminance(light.accent)).toBeLessThan(luminance(light.cloth));
    expect([dark.ink, light.ink]).toEqual(["#efebe2", "#1f1d1a"]);
  });

  test("it is bound in what new books are bound in", () => {
    store({ "folio.binding": "leather" });
    expect(chooseLook("a1", "Flatland").material).toBe("leather");
  });
});

describe("the binding", () => {
  test("a look without one, or with one that is not known, is cloth", () => {
    expect(bindingKind({ material: "leather" })).toBe("leather");
    expect(bindingKind({})).toBe("cloth");
    expect(bindingKind(null)).toBe("cloth");
    expect(bindingKind({ material: "tin" as "cloth" })).toBe("cloth");
    expect(bindingMaps({ material: "leather" }).tile).toBe(BINDINGS.leather.tile);
  });

  test("the choice for new books is kept, and only a real one counts", () => {
    store({});
    expect(defaultBinding()).toBe("cloth");
    setDefaultBinding("leather");
    expect(defaultBinding()).toBe("leather");
    store({ "folio.binding": "tin" });
    expect(defaultBinding()).toBe("cloth");
  });

  test("without a store it is cloth", () => {
    store(null);
    setDefaultBinding("leather");
    expect(defaultBinding()).toBe("cloth");
  });
});

test("colours go to numbers and back", () => {
  expect(hexToRgb("#fa0")).toEqual([255, 170, 0]);
  expect(rgbToHex(hexToRgb("#1d2f52"))).toBe("#1d2f52");
});
