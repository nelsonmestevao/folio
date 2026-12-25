import { expect, test } from "bun:test";

import {
  fromFor,
  fromOf,
  leavesOf,
  moved,
  onRight,
  pageOf,
  pagesAt,
  readTo,
  relay,
  spreadOf,
  startOf,
} from "./leaves.ts";
import type { BookMeta, Look } from "./types.ts";

type Places = Pick<BookMeta, "from" | "spread" | "side" | "bookmarks" | "flagNames" | "inner">;

const look = (coverMode: Look["coverMode"]): Look => ({
  cloth: "#335544",
  ink: "#ffffff",
  accent: "#ccaa55",
  coverMode,
});

test("with every page inside, page 1 lies alone on the right", () => {
  expect(pagesAt(1, 5, 0)).toEqual({ left: null, right: 1 });
  expect(pagesAt(1, 5, 1)).toEqual({ left: 2, right: 3 });
  expect(pagesAt(1, 5, 2)).toEqual({ left: 4, right: 5 });
  expect(pagesAt(1, 6, 3)).toEqual({ left: 6, right: null });
});

test("with the cover outside, page 2 begins on the right", () => {
  // Page 1 is the cover: it never comes again inside.
  expect(pagesAt(2, 6, 0)).toEqual({ left: null, right: 2 });
  expect(pagesAt(2, 6, 1)).toEqual({ left: 3, right: 4 });
  expect(pagesAt(2, 6, 2)).toEqual({ left: 5, right: 6 });
});

test("a scan's page 2 is the back of its cover, on the left at the front", () => {
  expect(pagesAt(3, 5, 0)).toEqual({ left: 2, right: 3 });
  expect(pagesAt(3, 5, 1)).toEqual({ left: 4, right: 5 });
});

test.each([1, 2, 3])("page to spread and back, with the leaves from page %d", (from) => {
  for (const pages of [4, 5, 11, 12]) {
    for (let n = from > 1 ? 2 : 1; n <= pages; n++) {
      const s = spreadOf(from, n);
      const { left, right } = pagesAt(from, pages, s);
      expect(onRight(from, n) ? right : left).toBe(n);
      expect(s).toBeLessThanOrEqual(leavesOf(pages, from));
      expect(spreadOf(from, pageOf(from, pages, s))).toBe(s);
    }
  }
});

test("a book from right to left begins at its last leaf", () => {
  const meta = { pages: 10, rtl: true, spread: 5 };
  expect(startOf(meta)).toBe(5);
  expect(pagesAt(1, 10, startOf(meta))).toEqual({ left: 10, right: null });
  expect(startOf({ pages: 10 })).toBe(0);
});

test("how far a book has been read, from either end", () => {
  expect(readTo({ pages: 10, spread: 0 })).toBe(0);
  expect(readTo({ pages: 10, spread: 2 })).toBe(4);
  expect(readTo({ pages: 10, spread: 2, from: 2 })).toBe(5);
  expect(readTo({ pages: 10, rtl: true, spread: 5 })).toBe(0);
  expect(readTo({ pages: 10, rtl: true, spread: 4 })).toBe(3);
  expect(readTo({ pages: 10, rtl: true, spread: 0 })).toBe(10);
});

test("the cover says with which page the leaves begin", () => {
  expect(fromFor({ look: look("cloth"), pages: 9, cut: 2 })).toBe(1);
  expect(fromFor({ look: look("image"), pages: 9, cut: 2 })).toBe(2);
  expect(fromFor({ look: look("image"), pages: 9 })).toBe(3);
  expect(fromFor({ look: look("image"), pages: 1 })).toBe(1);
});

test("a place moves with the even page that is open there", () => {
  for (const s of [1, 2, 3]) {
    const page = pagesAt(1, 20, s).left!;
    expect(Object.values(pagesAt(2, 20, moved(s, 1, 2)))).toContain(page);
    expect(moved(moved(s, 1, 2), 2, 1)).toBe(s);
  }
});

test("laying the pages anew takes the places along", () => {
  const meta: Places = {
    spread: 4,
    bookmarks: [4, 2],
    flagNames: { 2: "Here" },
    inner: 0.1,
  };
  expect(relay(meta, 3)).toBe(true);
  // Pages 8 and 4 were on the left. They still are, one spread earlier.
  expect(meta).toEqual({
    from: 3,
    spread: 3,
    bookmarks: [1, 3],
    flagNames: { 1: "Here" },
    inner: 0.1,
  });
  expect(relay(meta, 3)).toBe(false);
  expect(relay(meta, 1)).toBe(true);
  expect(meta.spread).toBe(4);
  expect(fromOf(meta)).toBe(1);
  expect("from" in meta).toBe(false);
});

test("a single page stays the same page, and its margin is measured again", () => {
  const meta: Places = { spread: 3, side: 1, inner: 0.1 };
  relay(meta, 2);
  // Page 7 was on the right: now it is on the left.
  expect(meta).toEqual({ from: 2, spread: 3, side: 0 });
});
