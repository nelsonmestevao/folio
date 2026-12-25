import { expect, test } from "bun:test";

import { placeBeside } from "./place.ts";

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
