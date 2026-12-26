import { expect, test } from "bun:test";

import { placeAside, placeBeside, placeLow, placeNear, placeOver } from "./place.ts";

const screen = { width: 1280, height: 800 };
const box = (left: number, top: number, width = 46, height = 46) => ({
  left,
  top,
  width,
  right: left + width,
  bottom: top + height,
});

test("under a button on the left it begins there, under one on the right it ends there", () => {
  expect(placeBeside(box(100, 9), 240, screen)).toEqual({ left: 96, top: 64 });
  expect(placeBeside(box(1200, 9), 240, screen)).toEqual({ left: 1010, top: 64 });
});

test("it stays on the screen", () => {
  expect(placeBeside(box(12, 9), 240, screen).left).toBe(10);
  expect(placeBeside(box(330, 9), 380, { width: 390, height: 844 }).left).toBe(10);
});

test("over a button at the foot it stands in the middle, above the tray", () => {
  expect(placeBeside(box(600, 736), 200, screen, 738)).toEqual({ left: 523, bottom: 72 });
});

test("the tools for picked words stand over them, and under them near the top", () => {
  const tools = { width: 200, height: 46 };
  const words = (t: number) => ({ l: 300, r: 400, t, b: t + 20 });
  expect(placeOver(words(400), tools, screen)).toEqual({ left: 250, top: 332 });
  expect(placeOver(words(40), tools, screen)).toEqual({ left: 250, top: 86 });
  // (at the edge they stay on the screen)
  expect(placeOver({ ...words(400), l: 0, r: 20 }, tools, screen).left).toBe(8);
  // (words as high as the screen: neither over nor under)
  expect(placeOver({ l: 300, r: 400, t: 10, b: 790 }, tools, screen).top).toBe(8);
});

test("a flag's label stands to its right, and to its left at the edge", () => {
  const tip = { width: 120, height: 44 };
  expect(placeAside({ l: 500, r: 510, t: 100, b: 120 }, tip, screen)).toEqual({
    left: 520,
    top: 96,
  });
  expect(placeAside({ l: 1200, r: 1210, t: 0, b: 20 }, tip, screen)).toEqual({
    left: 1070,
    top: 8,
  });
});

test("beside a note it leaves the note free, and stays on the screen", () => {
  const size = { width: 330, height: 220 };
  // (a note in the left margin, one in the right margin)
  expect(placeNear({ l: 200, r: 300, t: 300, b: 340 }, size, screen).left).toBe(314);
  expect(placeNear({ l: 900, r: 1000, t: 300, b: 340 }, size, screen).left).toBe(556);
  // one at the foot of the page
  expect(placeNear({ l: 200, r: 300, t: 760, b: 790 }, size, screen).top).toBe(572);
  // on a phone there is room only over or under it
  const phone = { width: 390, height: 844 };
  expect(placeNear({ l: 100, r: 250, t: 400, b: 460 }, size, phone)).toEqual({
    left: 10,
    top: 158,
  });
});

test("on a phone tools stand low, but never over the words they belong to", () => {
  const phone = { width: 390, height: 844 };
  const tools = { width: 300, height: 46 };
  const line = (t: number) => ({ l: 40, r: 340, t, b: t + 20 });
  expect(placeLow(line(200), tools, phone, 772)).toEqual({ left: 45, top: 714 });
  const near = placeLow(line(700), tools, phone, 772);
  expect(near.top + tools.height).toBeLessThan(700);
});
