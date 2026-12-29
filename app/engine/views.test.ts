import { expect, test } from "bun:test";

import { lineAt, outlineRows, resumeAt } from "./views.ts";

const outline = Array.from({ length: 500 }, (_, i) => ({
  title: `Line ${i + 1}`,
  page: i + 1,
  depth: 0,
}));

test("the chapter of a page is found far down a long outline too", () => {
  expect(lineAt(outline, 490, { solo: true })).toBe(489);
});

test("a panel lays out the first 400 lines", () => {
  expect(outlineRows(outline, String)).toHaveLength(400);
});

test("the reading action uses the saved side and printed page name", () => {
  const book = { pages: 8, spread: 1, nums: { labels: ["i", "ii", "iii"] } };
  expect(resumeAt(book)).toBe("ii");
  expect(resumeAt({ ...book, side: 1 })).toBe("iii");
  expect(resumeAt({ ...book, near: { page: 3, u: 0, v: 0, cm: 1 } })).toBe("iii");
  expect(resumeAt({ ...book, spread: 0 })).toBeNull();
});

test("a cover does not count twice, and the last blank back still names the last page", () => {
  expect(resumeAt({ pages: 10, spread: 1, from: 3 })).toBe("4");
  expect(resumeAt({ pages: 11, spread: 6 })).toBe("11");
});

test("a book read from right to left starts at the other end", () => {
  const book = { pages: 8, rtl: true, spread: 4 };
  expect(resumeAt(book)).toBeNull();
  expect(resumeAt({ ...book, spread: 0 })).toBe("1");
});
