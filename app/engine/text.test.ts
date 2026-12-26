import { expect, test } from "bun:test";

import { Numbers, type PageWords, paragraphs, type TextLine } from "./text.ts";

test("a missing page is never rounded to a nearby one", () => {
  const pages = new Numbers({ pages: 12 });
  for (const invalid of ["4x", "0", "13", "(4", "4)", "(13)", ""]) {
    expect(pages.page(invalid, 4)).toBeNull();
  }
  expect(pages.page("1", 4, 2)).toBeNull();
  expect(pages.page(" 4 ", 1)).toBe(4);
  expect(pages.page("04", 1)).toBe(4);
});

test("printed labels choose the closest exact match, brackets count PDF pages", () => {
  const pages = new Numbers({ pages: 4, nums: { labels: ["i", "ii", "1", "i"] } });
  expect(pages.page("I", 3)).toBe(4);
  expect(pages.page("i", 1, 2)).toBe(4);
  expect(pages.page("1", 1)).toBe(3);
  expect(pages.page("2", 1)).toBeNull();
  expect(pages.page("(2)", 1)).toBe(2);
});

/** A page of lines, each [its words, how far in it starts, its base line, its size]. */
function pageOf(...rows: [string, number, number, number?][]): PageWords {
  let str = "";
  const lines = rows.map(([words, x0, base, h = 0.02]) => {
    const a = str.length;
    str += `${words}\n`;
    return { a, b: a + words.length, x0, x1: 0.9, y0: base - h, y1: base, base, h } as TextLine;
  });
  return { str, lines, xs: [], xe: [], place: 1 };
}

test("a page is read out in paragraphs, with its broken words whole", () => {
  const page = pageOf(
    ["The Lamps", 0.1, 0.1, 0.04],
    ["The keeper coun-", 0.1, 0.2],
    ["ted the lamps.", 0.1, 0.23],
    ["Then he slept.", 0.14, 0.26],
    ["The sea went on.", 0.1, 0.29],
    ["12", 0.5, 0.9],
  );
  expect(paragraphs(page)).toEqual([
    "The Lamps",
    "The keeper counted the lamps.",
    "Then he slept. The sea went on.",
    "12",
  ]);
});

test("a page without words has no paragraphs", () => {
  expect(paragraphs(pageOf())).toEqual([]);
});
