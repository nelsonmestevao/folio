import { expect, test } from "bun:test";

import { breakLines, fill, FORCED, type Item, NEVER } from "./lines.ts";

const space: Item = { s: 1, w: 1, y: 0.5, z: 0.3 };
const newline: Item[] = [{ s: 1, w: 0, y: 0, z: 0, f: 1 }, { p: FORCED }];
const end: Item[] = [{ p: NEVER }, ...newline];
const width = () => 10;

for (const layout of [fill, breakLines]) {
  test(`${layout.name} keeps an overlong word on one line`, () => {
    const lines = layout([{ w: 11 }, ...end], width);
    expect(lines.map(({ a, b }) => [a, b])).toEqual([[0, 3]]);
  });

  test(`${layout.name} keeps the words on either side of a long word`, () => {
    const items = [{ w: 5 }, space, { w: 11 }, space, { w: 4 }, ...end];
    expect(layout(items, width).map(({ a, b }) => [a, b])).toEqual([
      [0, 1],
      [2, 3],
      [4, 7],
    ]);
  });

  test(`${layout.name} keeps an intentional blank line after a long word`, () => {
    const items = [{ w: 11 }, ...newline, ...newline, { w: 5 }, ...end];
    expect(layout(items, width).map(({ a, b }) => [a, b])).toEqual([
      [0, 2],
      [4, 4],
      [5, 8],
    ]);
  });
}

test("a hyphen takes room at the end of a line", () => {
  const items: Item[] = [{ w: 9 }, { p: 50, h: 1, w: 1 }, { w: 6 }, ...end];
  const lines = breakLines(items, width);
  expect(lines.map(({ a, b }) => [a, b])).toEqual([
    [0, 1],
    [2, 5],
  ]);
  expect(lines[0].r).toBe(0);
});
