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
