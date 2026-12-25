import { expect, test } from "bun:test";

import { placeAside, placeBeside, placeOver } from "./place.ts";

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
