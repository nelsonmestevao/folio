import { expect, test } from "bun:test";

import type { PDFDocumentProxy } from "pdfjs-dist";

import { mapFrom } from "../lib/upload.ts";
import { readPage } from "./text.ts";
import { followsWords, moveMarks, notesOn, type SetBook } from "./textmarks.ts";
import { isTyped, lineOf } from "./typed.ts";
import type { Marks, Stroke } from "./types.ts";

// A book of one block of text, on pages of 300 × 400 points: each line from x = 50, six points a letter.
const W = 300;
const H = 400;
const WIDE = 6;
const SIZE = 10;

type Line = { text: string; y: number };

function book(pages: Line[][]): SetBook {
  let letter = 0;
  const lines = pages.map((page) =>
    Float32Array.from(
      page.flatMap(({ text, y }) => {
        const line = [0, letter, 50, 50 + text.length * WIDE, y];
        letter += text.replace(/[^\p{L}\p{N}]/gu, "").length;
        return line;
      }),
    ),
  );
  const getPage = async (n: number) => ({
    getViewport: () => ({ width: W, height: H, transform: [1, 0, 0, -1, 0, H] }),
    // (one piece for each letter, so that no canvas is needed to measure them)
    getTextContent: async () => ({
      styles: {},
      items: pages[n - 1].flatMap(({ text, y }) =>
        [...text].map((str, i) => ({
          str,
          width: WIDE,
          height: SIZE,
          transform: [SIZE, 0, 0, SIZE, 50 + i * WIDE, H - y],
          fontName: "f",
          hasEOL: i === text.length - 1,
        })),
      ),
    }),
    cleanup: () => true,
  });
  // (only what is asked of a PDF here)
  const doc = { numPages: pages.length, getPage } as unknown as PDFDocumentProxy;
  return { doc, map: { places: new Float32Array(2 * pages.length), lines } };
}

/** A highlighter's stroke along a line, from one x to another, in points. */
const lit = (from: number, to: number, base: number, more: Partial<Stroke> = {}): Stroke => ({
  tool: "yellow",
  t: "",
  tip: "chisel",
  c: [255, 240, 130],
  w: 12 / W,
  pts: [from / W, (base - 2.9) / H, to / W, (base - 2.9) / H],
  ...more,
});
const pen = (...points: number[]): Stroke => ({
  tool: "pen",
  w: 2 / W,
  pts: points.map((v, i) => v / (i % 2 ? H : W)),
});

const before = book([
  [
    { text: "the road was dry", y: 100 },
    { text: "and the day hot", y: 120 },
  ],
]);
const after = book([
  [{ text: "the road was", y: 80 }],
  [
    { text: "dry and the", y: 80 },
    { text: "day hot", y: 100 },
  ],
]);

/** The words a stroke lies on. */
async function under({ doc }: SetBook, n: number, s: Stroke) {
  const t = await readPage(doc, n, W / H);
  const xs = s.pts.filter((_, i) => i % 2 === 0);
  const line = t.lines.find((l) => l.y0 < s.pts[1] && l.y1 > s.pts[1])!;
  let words = "";
  for (let i = line.a; i < line.b; i++) {
    const mid = (t.xs[i] + t.xe[i]) / 2;
    if (mid > Math.min(...xs) && mid < Math.max(...xs)) words += t.str[i];
  }
  return words;
}

test("what is highlighted goes along with its words, over lines and pages", async () => {
  // “was dry” and, in the next line, “and the”: one piece
  const marks: Marks = new Map([[1, [lit(104, 146, 100), lit(50, 92, 120)]]]);
  const { marks: moved } = await moveMarks(marks, before, after);
  expect([...moved.keys()]).toEqual([1, 2]);
  expect(moved.get(1)).toHaveLength(1);
  expect(moved.get(2)).toHaveLength(1);
  expect(await under(after, 1, moved.get(1)![0])).toBe("was");
  expect(await under(after, 2, moved.get(2)![0])).toBe("dry and the");
  expect(moved.get(2)![0]).toMatchObject({ tool: "yellow", c: [255, 240, 130], tip: "chisel" });
  expect(marks.get(1)).toHaveLength(2); // (the old ones are left as they were)
});

test("what is written by hand keeps its shape and stays beside its line", async () => {
  // in the margin on the right of “and the day hot”, which begins on the second page now
  const note = pen(200, 116, 210, 124);
  const { marks: moved } = await moveMarks(new Map([[1, [note]]]), before, after);
  expect([...moved.keys()]).toEqual([2]);
  const [s] = moved.get(2)!;
  const [x0, y0, x1, y1] = s.pts.map((v, i) => v * (i % 2 ? H : W));
  expect(x1 - x0).toBeCloseTo(10, 1);
  expect(y1 - y0).toBeCloseTo(8, 1);
  expect((y0 + y1) / 2).toBeCloseTo(80, 1);
  expect(s.w).toBeCloseTo(note.w, 6);
});

test("a page without marks gives none", async () => {
  expect((await moveMarks(new Map([[1, []]]), before, after)).marks.size).toBe(0);
});

test("only a highlighter set down on a line follows the words", () => {
  expect(followsWords(lit(50, 80, 100))).toBe(true);
  expect(followsWords(lit(50, 80, 100, { t: undefined }))).toBe(false);
  expect(followsWords(pen(1, 1, 2, 2))).toBe(false);
});

test("strokes that belong together are one note", () => {
  const pink: [number, number, number] = [255, 150, 200];
  const notes = notesOn(
    [
      pen(60, 300, 80, 305),
      lit(50, 200, 100),
      lit(50, 120, 114),
      pen(84, 300, 95, 306),
      lit(50, 120, 200, { c: pink }),
    ],
    W / H,
  );
  expect(notes.map((n) => [n.strokes.length, n.color])).toEqual([
    [2, [255, 240, 130]],
    [1, pink],
    [2, null],
  ]);
  expect(notes[2].x0).toBeCloseTo(60 / W, 6);
  expect(notes[2].x1).toBeCloseTo(95 / W, 6);
});

test("with the maps of an old backup, whose lists are objects, marks go along too", async () => {
  const old = (b: SetBook) => ({ ...b, map: mapFrom(JSON.stringify(b.map))! });
  const marks: Marks = new Map([[1, [lit(104, 146, 100), lit(50, 92, 120)]]]);
  const { marks: moved } = await moveMarks(marks, old(before), old(after));
  expect([...moved.keys()]).toEqual([1, 2]);
  expect(await under(after, 2, moved.get(2)![0])).toBe("dry and the");
});

const typed = (x0: number, y0: number, x1: number, y1: number, more: Partial<Stroke> = {}) => ({
  tool: "type" as const,
  t: "Hm",
  w: 7 / W,
  pts: [x0 / W, y0 / H, x1 / W, y1 / H],
  ...more,
});

test("a typed note goes along with the line it stood beside", async () => {
  // on the right of “and the day hot”, which begins on the second page now
  const note = typed(200, 115, 260, 125);
  const { marks: moved } = await moveMarks(new Map([[1, [note]]]), before, after);
  expect([...moved.keys()]).toEqual([2]);
  const [s] = moved.get(2)!;
  expect(s).toMatchObject({ tool: "type", t: "Hm", w: note.w });
  expect(s.paper).toBeUndefined();
  expect((s.pts[1] + s.pts[3]) / 2).toBeCloseTo(80 / H, 2);
  expect(s.pts[2] - s.pts[0]).toBeCloseTo(60 / W, 4);
});

test("a typed note moves to blank paper when the print grows", async () => {
  const wide = book([[{ text: "the road was dry and the day hot, so", y: 80 }]]);
  const { marks: moved } = await moveMarks(
    new Map([[1, [typed(150, 95, 290, 105)]]]),
    before,
    wide,
  );
  const [s] = moved.get(1)!;
  expect(isTyped(s)).toBe(true);
  expect(s.paper).toBeUndefined();
  expect(s.pts[1] > 83 / H || s.pts[3] < 72 / H || s.pts[0] > 265 / W).toBe(true);
  expect(s.t).toBe("Hm");
});

test("each typed note is a note of its own, even close to what is written by hand", () => {
  const notes = notesOn(
    [typed(20, 100, 80, 110), pen(82, 105, 90, 106), typed(20, 112, 80, 122)],
    W / H,
  );
  expect(notes.map((n) => n.typed?.t)).toEqual(["Hm", undefined, "Hm"]);
});

test("one Post-it follows its words onto two pages even when moved far away", async () => {
  const note = typed(80, 320, 190, 370, {
    paper: [255, 240, 130],
    fold: true,
    anchor: [[0, 104 / W, 92 / H, 146 / W, 102 / H, false]],
  });
  const { marks } = await moveMarks(new Map([[1, [note]]]), before, after);
  expect([...marks.keys()]).toEqual([1]);
  const [moved] = marks.get(1)!;
  expect(moved.fold).toBe(true);
  expect(moved.anchor?.map((a) => a[0])).toEqual([0, 1]);
  const { marks: back } = await moveMarks(marks, after, before);
  const lines = back.get(1)![0].anchor!;
  expect(lines[0][1]).toBeCloseTo(104 / W);
  expect(lines.at(-1)![3]).toBeCloseTo(146 / W);
});

test("a line under words follows them onto two pages, and is a note of its own", async () => {
  const line = lineOf([[0, 104 / W, 92 / H, 146 / W, 102 / H, false]], [255, 186, 104]);
  const { marks } = await moveMarks(new Map([[1, [line]]]), before, after);
  const [moved] = marks.get(1)!;
  expect(moved).toMatchObject({ tool: "under", c: line.c });
  expect(moved.anchor?.map((a) => a[0])).toEqual([0, 1]);
  expect(notesOn([line, pen(82, 105, 90, 106)], W / H).map((n) => !!n.line)).toEqual([true, false]);
});
