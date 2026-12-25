import { describe, expect, test } from "bun:test";
import { samePixels } from "./pixels.ts";

/** A 100x100 white image, with `count` pixels made darker by `levels`. */
function image(count = 0, levels = 0, width = 100) {
  const data = new Uint8Array(width * 100 * 4).fill(255);
  for (let i = 0; i < count; i++) data.fill(255 - levels, i * 4, i * 4 + 3);
  return { width, height: 100, data };
}

describe("samePixels", () => {
  test("counts a few pixels a level or two apart as the same", () => {
    expect(samePixels(image(), image())).toBe(true);
    expect(samePixels(image(), image(100, 2))).toBe(true);
  });

  test("sees a change of a few pixels that is more than noise", () => {
    expect(samePixels(image(), image(1, 40))).toBe(false);
  });

  test("sees a subtle change over many pixels, like white to gray-50", () => {
    expect(samePixels(image(), image(1_000, 5))).toBe(false);
  });

  test("sees a change of size", () => {
    expect(samePixels(image(), image(0, 0, 101))).toBe(false);
  });
});
