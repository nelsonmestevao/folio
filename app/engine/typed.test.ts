import { expect, test } from "bun:test";

import {
  begun,
  boxOf,
  isOn,
  linesOf,
  marginAt,
  MOST,
  onPaper,
  papersOf,
  settled,
  wholePage,
  withWords,
} from "./typed.ts";
import type { Rgb } from "./types.ts";

const ASPECT = 0.7;
const INK: Rgb = [24, 23, 22];
const YELLOW: Rgb = [255, 240, 130];
const PRINT = { l: 0.15, r: 0.85, t: 0.1, b: 0.88 };
const PAGE = wholePage(ASPECT);

const at = (u: number, v: number, print = PRINT) =>
  begun({ u, v, margin: marginAt(print, u, v, ASPECT), ink: INK, paper: YELLOW }, ASPECT);

test("lines break between words, and a long word where it has to", () => {
  expect(linesOf("the raven sat", 9)).toEqual(["the raven", "sat"]);
  expect(linesOf("the raven sat", 8)).toEqual(["the", "raven", "sat"]);
  expect(linesOf("nevermore", 4)).toEqual(["neve", "rmor", "e"]);
  expect(linesOf("one\n\ntwo", 9)).toEqual(["one", "", "two"]);
  expect(linesOf("", 9)).toEqual([""]);
});

test("a Chinese sign and a picture are as wide as two letters, and stay whole", () => {
  expect(linesOf("漢字漢字", 4)).toEqual(["漢字", "漢字"]);
  expect(linesOf("👩‍🚀👩‍🚀👩‍🚀", 4)).toEqual(["👩‍🚀👩‍🚀", "👩‍🚀"]);
  expect(linesOf("e\u0301e\u0301", 1)).toEqual(["e\u0301", "e\u0301"]);
});

test("beside the print a note stands in the margin, on the print it is a post-it", () => {
  const left = at(0.05, 0.5);
  expect(left.paper).toBeUndefined();
  expect(left.pts[0]).toBeGreaterThan(0);
  expect(left.pts[2]).toBeLessThan(PRINT.l);
  const right = at(0.95, 0.5);
  expect(right.pts[0]).toBeGreaterThan(PRINT.r);
  expect(right.pts[2]).toBeLessThan(1);
  expect(at(0.5, 0.04).paper).toBeUndefined();
  expect(at(0.5, 0.95).paper).toBeUndefined();
  expect(at(0.5, 0.5).paper).toEqual(YELLOW);
});

test("where the margin has no room, it is a post-it too", () => {
  expect(at(0.02, 0.5, { ...PRINT, l: 0.05 }).paper).toEqual(YELLOW);
});

test("a post-it stays on the page, wherever you tap", () => {
  for (const [u, v] of [
    [0, 0],
    [1, 1],
    [0.5, 1],
  ] as const) {
    const [x0, y0, x1, y1] = begun({ u, v, margin: null, ink: INK, paper: YELLOW }, ASPECT).pts;
    expect(Math.min(x0!, y0!)).toBeGreaterThan(0);
    expect(Math.max(x1!, y1!)).toBeLessThan(1);
  }
});

test("a note grows with its words, up to what there is room for", () => {
  const empty = at(0.5, 0.9 - 0.05);
  const long = withWords(empty, "word ".repeat(40), PAGE, ASPECT);
  expect(long.full).toBe(false);
  expect(boxOf(long.note, ASPECT).y1).toBeLessThan(1);
  const high = (s: typeof empty) => s.pts[3]! - s.pts[1]!;
  expect(high(long.note)).toBeGreaterThan(high(empty));

  const much = withWords(empty, "word ".repeat(390), PAGE, ASPECT);
  expect(much.full).toBe(true);
  expect("word ".repeat(390).startsWith(much.note.t)).toBe(true);
  expect(much.note.t.length).toBeGreaterThan(500);
  expect(much.note.pts[3]).toBeLessThan(1);
});

test("a note above the print does not run down into it", () => {
  const margin = marginAt(PRINT, 0.5, 0.04, ASPECT)!;
  const { note, full } = withWords(at(0.5, 0.04), "line\n".repeat(20), margin, ASPECT);
  expect(full).toBe(true);
  expect(note.pts[3]).toBeLessThan(PRINT.t);
});

test("what nobody sees is not typed", () => {
  const { note } = withWords(at(0.5, 0.5), "a\u0000b\u0085\r\nc\td", PAGE, ASPECT);
  expect(note.t).toBe("ab\nc  d");
});

test("moving it a thousand times does not break its lines anew", () => {
  let { note } = withWords(at(0.5, 0.5), "x".repeat(21) + "y", PAGE, ASPECT);
  const high = note.pts[3]! - note.pts[1]!;
  for (let i = 0; i < 1000; i++) {
    const by = i % 2 ? 0.01233 : -0.01234;
    note = settled({ ...note, pts: note.pts.map((x) => x + by) }, PAGE, ASPECT);
  }
  expect(note.pts[3]! - note.pts[1]!).toBeCloseTo(high, 3);
});

test("a margin note put on the print gets a paper", () => {
  const { note } = withWords(at(0.05, 0.5), "a few words", PAGE, ASPECT);
  const paper = onPaper(note, YELLOW, ASPECT);
  expect(paper.t).toBe("a few words");
  expect(paper.paper).toEqual(YELLOW);
  expect(paper.w).toBeGreaterThan(note.w);
});

test("a folded one is a small tab, and only that can be touched", () => {
  const note = at(0.5, 0.5);
  const [x0, y0, x1, y1] = note.pts as [number, number, number, number];
  const corner = [x1 - 0.01, y1 - 0.01] as const;
  expect(isOn(note, ...corner, ASPECT)).toBe(true);
  const folded = { ...note, fold: true };
  expect(isOn(folded, ...corner, ASPECT)).toBe(false);
  expect(isOn(folded, x0 + 0.01, y0 + 0.01, ASPECT)).toBe(true);
  expect(isOn(note, x1 + 0.01, 0.5, ASPECT)).toBe(false);
  expect(isOn(note, x1 + 0.01, 0.5, ASPECT, 0.02)).toBe(true);
});

test("a page's shader hears of the topmost post-its, and of nothing else", () => {
  const paper = at(0.5, 0.5);
  expect(papersOf([at(0.05, 0.5), { tool: "pen", w: 0.002, pts: [0, 0] }], ASPECT)).toEqual([]);
  expect(
    papersOf(
      Array.from({ length: 20 }, () => paper),
      ASPECT,
    ),
  ).toHaveLength(MOST);
});
