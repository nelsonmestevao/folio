import { expect, test } from "bun:test";

import { Numbers } from "./text.ts";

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
