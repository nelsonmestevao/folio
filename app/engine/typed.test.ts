import { expect, test } from "bun:test";

import { fitNote, whiteAt, writeOnPage } from "./note-space.ts";
import { linesOf, rowsOf, runsOf, toggleStyle } from "./note-text.ts";
import {
  begun,
  boxOf,
  caretLine,
  colsOf,
  isOn,
  MOST,
  papersOf,
  postIt,
  resizePostIt,
  settled,
  underlines,
  wholePage,
  withWords,
} from "./typed.ts";
import type { Rgb } from "./types.ts";

const ASPECT = 0.7;
const INK: Rgb = [24, 23, 22];
const YELLOW: Rgb = [255, 240, 130];
const PRINT = [{ x0: 0.15, x1: 0.85, y0: 0.1, y1: 0.88 }];
const PAGE = wholePage(ASPECT);
const at = (u: number, v: number) => begun(whiteAt(PRINT, u, v, ASPECT)!, v, INK, ASPECT);
const post = (u = 0.5, v = 0.5) =>
  postIt([[0, u, v - 0.02, u + 0.1, v, false]], INK, YELLOW, ASPECT);

test("lines break between words, and a long word where it has to", () => {
  expect(linesOf("the raven sat", 9)).toEqual(["the raven", "sat"]);
  expect(linesOf("the raven sat", 8)).toEqual(["the", "raven", "sat"]);
  expect(linesOf("nevermore", 4)).toEqual(["neve", "rmor", "e"]);
  expect(linesOf("one\n\ntwo", 9)).toEqual(["one", "", "two"]);
  expect(linesOf("", 9)).toEqual([""]);
});

test("a caret follows wrapped words, spaces, whole graphemes and empty lines", () => {
  expect(rowsOf("abc  de\n\n👩‍🚀ab ", 4)).toEqual([
    { text: "abc", start: 0 },
    { text: "de", start: 5 },
    { text: "", start: 8 },
    { text: "👩‍🚀ab", start: 9 },
    { text: "", start: 17 },
  ]);
});

test("the caret moves down on a new line, including an empty one", () => {
  const note = { ...post(), t: "See\n\nHere" };
  const top = caretLine(note, 0, ASPECT);
  const mid = caretLine(note, 4, ASPECT);
  const last = caretLine(note, 5, ASPECT);
  expect(top).toBeGreaterThan(note.pts[1]!);
  expect(mid).toBeGreaterThan(top);
  expect(last - mid).toBeCloseTo(mid - top);
});

test("a space at the edge of a Post-it adds no extra line before Shift+Enter", () => {
  const note = post();
  const line = "x".repeat(colsOf(note));
  const { note: written } = withWords(note, line + " \nnext", PAGE, ASPECT);
  expect(written.pts).toEqual(note.pts);
  expect(rowsOf(written.t, colsOf(written))).toEqual([
    { text: line, start: 0 },
    { text: "next", start: line.length + 2 },
  ]);
});

test("a Chinese sign and a picture are as wide as two letters, and stay whole", () => {
  expect(linesOf("漢字漢字", 4)).toEqual(["漢字", "漢字"]);
  expect(linesOf("👩‍🚀👩‍🚀👩‍🚀", 4)).toEqual(["👩‍🚀👩‍🚀", "👩‍🚀"]);
  expect(linesOf("e\u0301e\u0301", 1)).toEqual(["e\u0301", "e\u0301"]);
});

test("dragging across print finds nearby paper and rewraps every word", () => {
  const note = { ...at(0.3, 0.04), t: "One two three four five", pts: [0.8, 0.5, 1.3, 0.6] };
  const moved = fitNote(PRINT, note, ASPECT)!;
  expect(moved.t).toBe(note.t);
  expect(moved.paper).toBeUndefined();
  expect(moved.pts[0]).toBeGreaterThan(0.85);
  expect(moved.pts[2]).toBeLessThan(1);
  expect(moved.pts[3] - moved.pts[1]).toBeGreaterThan(0.025);
  expect(fitNote([PAGE], note, ASPECT)).toBeNull();
});

test("the typewriter fills a clear line up to the next obstacle or page edge", () => {
  const start = at(0.06, 0.04);
  expect(start.pts[2]).toBe(PAGE.x1);
  const text = "one two three four five six seven eight nine ten eleven twelve thirteen";
  const obstacle = { x0: 0.81, x1: 0.9, y0: 0.02, y1: 0.07 };
  const { note } = writeOnPage([obstacle], start, text, ASPECT);
  expect(linesOf(note.t, colsOf(note))).toEqual([text]);
  expect(note.pts[2]).toBeLessThan(obstacle.x0);
  const longer = text + " and more words";
  const wrapped = writeOnPage([obstacle], note, longer, ASPECT).note;
  expect(wrapped.pts[2]).toBeCloseTo(0.805, 4);
  expect(linesOf(wrapped.t, colsOf(wrapped))).toHaveLength(2);
});

test("a second line can keep going beside the print below a wide first line", () => {
  const obstacle = { x0: 0.15, x1: 0.9, y0: 0.03, y1: 0.4 };
  const { note } = writeOnPage([obstacle], at(0.06, 0.017), "one two\nthree", ASPECT);
  const text = "one two\nthree four";
  const next = writeOnPage([obstacle], note, text, ASPECT);
  expect(next.full).toBe(false);
  expect(next.note.t).toBe(text);
  expect(next.note.pts[2]).toBeLessThan(obstacle.x0);
});

test("pasting several lines beside print keeps as many words as typing them", () => {
  const areas = [{ x0: 0.15, x1: 0.9, y0: 0.03, y1: 0.4 }];
  const start = begun(whiteAt(areas, 0.06, 0.017, ASPECT)!, 0.017, INK, ASPECT);
  const text = "one two\nthree four";
  let typed = start;
  for (const letter of text) typed = writeOnPage(areas, typed, typed.t + letter, ASPECT).note;

  const pasted = writeOnPage(areas, start, text, ASPECT);
  expect(typed.t).toBe(text);
  expect(pasted.note.t).toBe(typed.t);
  expect(pasted.full).toBe(false);
  expect(pasted.note.pts[0]).toBe(start.pts[0]);
  expect(pasted.note.pts[2]).toBeLessThan(areas[0].x0);
});

test("a paste keeps the longest prefix that fits between two blocks of print", () => {
  const areas = [
    { x0: 0.15, x1: 0.9, y0: 0.03, y1: 0.4 },
    { ...PAGE, y0: 0.06 },
  ];
  const start = begun(whiteAt(areas, 0.06, 0.017, ASPECT)!, 0.017, INK, ASPECT);
  const { note, full } = writeOnPage(areas, start, "one two\nthree four\nfive", ASPECT);
  expect(full).toBe(true);
  expect(note.t).toBe("one two\nthree four");
  expect(note.pts[3]).toBeLessThan(areas[1].y0);
});

test("a paste can grow up beside print near the foot of the page", () => {
  const areas = [{ x0: 0.15, x1: 0.9, y0: 0.5, y1: 0.97 }];
  const start = begun(whiteAt(areas, 0.06, 0.983, ASPECT)!, 0.983, INK, ASPECT);
  const text = "one two\nthree four";
  const { note, full } = writeOnPage(areas, start, text, ASPECT);
  expect(full).toBe(false);
  expect(note.t).toBe(text);
  expect(note.pts[2]).toBeLessThan(areas[0].x0);
  expect(note.pts[3]).toBeLessThanOrEqual(PAGE.y1);
});

test("moving out of a narrow margin undoes only automatic breaks", () => {
  const t = "one two three four\nfive six";
  const narrow = { ...at(0.9, 0.4), t };
  expect(linesOf(t, colsOf(narrow)).length).toBeGreaterThan(2);
  const moved = fitNote(PRINT, { ...narrow, pts: [0.1, 0.04, 0.186, 0.1] }, ASPECT)!;
  expect(moved.pts.slice(0, 2)).toEqual([0.1, 0.04]);
  expect(linesOf(moved.t, colsOf(moved))).toEqual(t.split("\n"));
});

test("a short wide gap can take a note that won't fit at its old width", () => {
  const note = { ...at(0.94, 0.5), t: "one line across" };
  const moved = fitNote(
    [
      { ...PAGE, y1: 0.47 },
      { ...PAGE, y0: 0.5 },
    ],
    note,
    ASPECT,
  )!;
  expect(moved.pts[1]).toBeGreaterThan(0.47);
  expect(moved.pts[3]).toBeLessThan(0.5);
  expect(moved.pts[2] - moved.pts[0]).toBeGreaterThan(0.15);
});

test("a post-it stays on the page, wherever you tap", () => {
  for (const [u, v] of [
    [0, 0],
    [1, 1],
    [0.5, 1],
  ] as const) {
    const [x0, y0, x1, y1] = post(u, v).pts;
    expect(Math.min(x0!, y0!)).toBeGreaterThan(0);
    expect(Math.max(x1!, y1!)).toBeLessThan(1);
  }
});

test("a note grows with its words, up to what there is room for", () => {
  const empty = post(0.5, 0.85);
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
  const margin = whiteAt(PRINT, 0.5, 0.04, ASPECT)!;
  const { note, full } = withWords(at(0.5, 0.04), "line\n".repeat(20), margin, ASPECT);
  expect(full).toBe(true);
  expect(note.pts[3]).toBeLessThan(PRINT[0].y0);
});

test("what nobody sees is not typed", () => {
  const { note } = withWords(post(), "a\u0000b\u0085\r\nc\td", PAGE, ASPECT);
  expect(note.t).toBe("ab\nc  d");
});

test("moving it a thousand times does not break its lines anew", () => {
  let { note } = withWords(post(), "x".repeat(21) + "y", PAGE, ASPECT);
  const high = note.pts[3]! - note.pts[1]!;
  for (let i = 0; i < 1000; i++) {
    const by = i % 2 ? 0.01233 : -0.01234;
    note = settled({ ...note, pts: note.pts.map((x) => x + by) }, PAGE, ASPECT);
  }
  expect(note.pts[3]! - note.pts[1]!).toBeCloseTo(high, 3);
});

test("resizing preserves the anchor, words and chosen height after edits", () => {
  const note = { ...post(), t: "One two three four" };
  const wide = resizePostIt(note, 0.93, 0.83, ASPECT);
  expect(wide.pts.slice(2)).toEqual([0.93, 0.83]);
  expect(withWords(wide, "One", PAGE, ASPECT).note.pts).toEqual(wide.pts);
  const small = resizePostIt(wide, 0, 0, ASPECT);
  expect(small.pts[2]).toBeLessThan(wide.pts[2]);
  expect(small.pts[3]).toBeGreaterThan(small.pts[1]);
  expect(small.t).toBe(note.t);
  expect(small.anchor).toEqual(note.anchor);
  expect(underlines(small)).toEqual([{ x0: 0.5, x1: 0.6, y0: 0.4974, y1: 0.5 }]);
});

test("a folded one is a small tab, and only that can be touched", () => {
  const note = post();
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
  const paper = post();
  expect(papersOf([at(0.05, 0.5), { tool: "pen", w: 0.002, pts: [0, 0] }], ASPECT)).toEqual([]);
  expect(
    papersOf(
      Array.from({ length: 20 }, () => paper),
      ASPECT,
    ),
  ).toHaveLength(MOST);
});

test("white space inside the text column and between columns can take a note", () => {
  const areas = [
    { x0: 0.1, x1: 0.9, y0: 0.1, y1: 0.2 },
    { x0: 0.1, x1: 0.4, y0: 0.4, y1: 0.9 },
    { x0: 0.6, x1: 0.9, y0: 0.4, y1: 0.9 },
  ];
  const gap = whiteAt(areas, 0.3, 0.3, ASPECT)!;
  expect(gap.y0).toBeGreaterThan(0.2);
  expect(gap.y1).toBeLessThan(0.4);
  const middle = whiteAt(areas, 0.45, 0.5, ASPECT)!;
  expect(middle.x1).toBeLessThan(0.6);
  expect(whiteAt(areas, 0.7, 0.5, ASPECT)).toBeNull();
  expect(whiteAt([], 0.5, 0.5, ASPECT)).not.toBeNull();
});

test("underlining follows changes to the text", () => {
  const note = toggleStyle({ ...at(0.05, 0.4), t: "One light", hand: true }, "under", 4, 9);
  expect(note.under).toBe("000011111");
  const { note: edited } = withWords(note, "Just one light", PAGE, ASPECT);
  expect(edited.under).toBe("00000000011111");
  expect(toggleStyle(edited, "under", 9, 14).under).toBeUndefined();
  expect(toggleStyle(edited, "under", 0, 0).under).toBe(true);
});

test("a word can have more than one style and lose just one", () => {
  const note = { ...at(0.05, 0.4), t: "One light" };
  const bold = toggleStyle(note, "bold", 0, 0);
  const both = toggleStyle(bold, "italic", 0, 3);
  const all = toggleStyle(both, "under", 0, 3);
  expect(runsOf(all, all.t)).toEqual([
    { text: "One", bold: true, italic: true, under: true },
    { text: " light", bold: true, italic: false, under: false },
  ]);
  const plain = toggleStyle(all, "bold", 0, 3);
  expect(plain.bold).toBe("000111111");
  expect(plain.italic).toBe("111000000");
  expect(plain.under).toBe("111000000");
  const { note: edited } = withWords(plain, "Once light", PAGE, ASPECT);
  expect(runsOf(edited, "Once")[0]).toEqual({
    text: "Once",
    bold: false,
    italic: true,
    under: true,
  });
  expect(runsOf(edited, "light", 5)[0]).toEqual({
    text: "light",
    bold: true,
    italic: false,
    under: false,
  });
});
