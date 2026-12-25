import { expect, test } from "bun:test";

import { lineAt, outlineRows } from "./views.ts";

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
