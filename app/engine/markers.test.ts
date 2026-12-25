import { expect, test } from "bun:test";

import { flagsOf } from "./markers.ts";
import type { Look } from "./types.ts";

const look = (cloth: string): Look => ({
  cloth,
  ink: "#ffffff",
  accent: "#ccaa55",
  coverMode: "cloth",
});

const tones = (cloth: string, bookmarks: number[]) =>
  flagsOf({ pages: 40, bookmarks, look: look(cloth) }).map((f) => f.tone);

test("a flag has the colour of its book", () => {
  expect(tones("#335544", [3])).toEqual(["#335544"]);
  expect(tones("#aa2233", [3])).toEqual(["#aa2233"]);
});

test("flags beside each other differ a little", () => {
  const three = tones("#335544", [3, 6, 9]);
  expect(three).toContain("#335544");
  expect(new Set(three).size).toBe(3);
});

test("flags on a dark book keep its hue, and don't turn black", () => {
  for (const tone of tones("#1d2f52", [3, 6, 9])) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(tone.slice(i, i + 2), 16));
    expect(b).toBeGreaterThan(0x40);
    expect(b).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(r);
  }
});
