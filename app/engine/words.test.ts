import { expect, test } from "bun:test";

import type { PDFDocumentProxy } from "pdfjs-dist";

import type { Find } from "./ink.ts";
import { BookText } from "./text.ts";
import type { BookMeta } from "./types.ts";
import { Words } from "./words.ts";

const WIDE = 6;
const SIZE = 10;

/** A PDF of pages of 300 × 400 points, each with some lines of text; it says how often a page was asked for. */
function pdf(pages: string[][]) {
  const read: number[] = [];
  const getPage = async (n: number) => {
    read.push(n);
    await new Promise((done) => setTimeout(done, 2 * n)); // (one after another, as the worker hands them over)
    return {
      getViewport: () => ({ width: 300, height: 400, transform: [1, 0, 0, -1, 0, 400] }),
      // (one piece for each letter, so that no canvas is needed to measure them)
      getTextContent: async () => ({
        styles: {},
        items: pages[n - 1].flatMap((text, line) =>
          [...text].map((str, i) => ({
            str,
            width: WIDE,
            height: SIZE,
            transform: [SIZE, 0, 0, SIZE, 50 + i * WIDE, 350 - 20 * line],
            fontName: "f",
            hasEOL: i === text.length - 1,
          })),
        ),
      }),
      cleanup: () => true,
    };
  };
  // (only what is asked of a PDF here)
  return { doc: { numPages: pages.length, getPage } as unknown as PDFDocumentProxy, read };
}

/** An open book with these pages, all read, lying open at pages 2 and 3; the reader round its words is left out. */
function open(pages: string[][], { rtl = false } = {}) {
  const { doc, read } = pdf(pages);
  const meta = { pages: pages.length, rtl } as BookMeta; // (all that a search needs of it)
  const text = new BookText(meta, 0.75);
  text.doc = doc;
  text.pages = pages.map((lines) => lines.join("\n"));
  text.done = pages.length;
  const marked: Map<number, Find[]>[] = [];
  const went: number[] = [];
  const parts = {
    meta,
    text,
    d: { from: 1 },
    s: 1,
    fan: null,
    search: null,
    zoomed: false,
    ink: { setFinds: (finds: Map<number, Find[]>) => marked.push(finds) },
    app: { invalidate() {}, ui: { syncFinder() {} } },
    canTurn: () => true,
    goToPage: (n: number) => went.push(n),
    pageHere: () => 2,
    sideWith: (n: number) => n % 2,
  };
  const words = Object.assign(Object.create(Words.prototype), parts) as Words;
  return { words, marked, read, went };
}

/** Whatever was asked for is there: the last page takes 18 ms. */
const settle = () => new Promise((done) => setTimeout(done, 40));

const BOOK = [
  ["the lamp"],
  ["a lamp and a Lamp"],
  ["no light"],
  ["the lamps"],
  [],
  [],
  [],
  [],
  ["one lamp more"],
];

test("a search finds every place, whatever the case", () => {
  const { words } = open(BOOK);
  expect(words.lookFor("lamp")).toBe(5);
  expect(words.search!.hits.map((hit) => hit.n)).toEqual([1, 2, 2, 4, 9]);
  expect(words.search!.at).toBe(-1);
  expect(words.lookFor("candle")).toBe(0);
});

test("the finds are marked on the pages about, where the words stand", async () => {
  const { words, marked } = open(BOOK);
  words.lookFor("lamp");
  await settle();

  const finds = marked.at(-1)!;
  expect([...finds.keys()].sort()).toEqual([1, 2, 4]); // (page 9 is far off)
  const [first, second] = finds.get(2)!;
  expect(first.x0).toBeCloseTo((50 + 2 * WIDE) / 300, 1);
  expect(second.x0).toBeGreaterThan(first.x1);
  expect(first.y1).toBeGreaterThan(first.y0);
  expect([first.on, second.on]).toEqual([false, false]);
});

test("stepping through the finds begins where you are, marks the one you are at and goes round", async () => {
  const { words, marked, went } = open(BOOK);
  words.lookFor("lamp");
  words.nextFind(1);
  await settle();
  expect(words.search!.at).toBe(1); // (page 2 is open: its first)
  expect(
    marked
      .at(-1)!
      .get(2)!
      .map((find) => find.on),
  ).toEqual([true, false]);

  words.nextFind(-1);
  words.nextFind(-1);
  expect(words.search!.at).toBe(4);
  words.nextFind(1);
  expect(words.search!.at).toBe(0);
  expect(went).toEqual([2, 1, 9, 1]);
});

test("a book read from right to left lists its finds from the last page on", () => {
  const { words } = open(BOOK, { rtl: true });
  words.lookFor("lamp");
  expect(words.search!.hits.map((hit) => hit.n)).toEqual([9, 4, 2, 2, 1]);
  const [, , a, b] = words.search!.hits;
  expect(a.a).toBeLessThan(b.a);
});

test("the end of a search takes the marks away", async () => {
  const { words, marked } = open(BOOK);
  words.lookFor("lamp");
  await settle();
  words.endSearch();
  expect(words.search).toBeNull();
  expect(marked.at(-1)!.size).toBe(0);
});

test("pages full of finds are read once each, and marked once more for each", async () => {
  const line = "lamp lamp lamp lamp lamp lamp";
  const { words, marked, read } = open([[line], [line], [line], [line], [line]]);
  words.lookFor("lamp");
  await settle();

  expect(read.sort()).toEqual([1, 2, 3, 4, 5]);
  expect(marked.at(-1)!.get(5)).toHaveLength(6);
  expect(marked.length).toBeLessThanOrEqual(6);
});
