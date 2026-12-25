import { expect, test } from "bun:test";

import { isForControl } from "./keys.ts";

const on = (tag: string, more: Partial<Parameters<typeof isForControl>[0]> = {}) => ({
  tag,
  byKeys: true,
  inDialog: false,
  inPopover: false,
  inMenu: false,
  typing: false,
  ...more,
});

test("with no control in focus every key is the engine's", () => {
  for (const key of ["Enter", " ", "ArrowRight", "b", "Escape"])
    expect(isForControl(on("BODY"), key)).toBe(false);
});

test("a button or a link that was reached with the keyboard keeps Enter and Space", () => {
  for (const tag of ["BUTTON", "A", "SUMMARY"]) {
    expect(isForControl(on(tag), "Enter")).toBe(true);
    expect(isForControl(on(tag), " ")).toBe(true);
    // (you still turn pages, and close things)
    expect(isForControl(on(tag), "ArrowRight")).toBe(false);
    expect(isForControl(on(tag), "Escape")).toBe(false);
  }
});

test("a button that was only clicked leaves the keys to the book", () => {
  expect(isForControl(on("BUTTON", { byKeys: false }), " ")).toBe(false);
  expect(isForControl(on("BUTTON", { byKeys: false }), "Enter")).toBe(false);
});

test("a field keeps every key but Escape, which has to lead out of it", () => {
  for (const tag of ["INPUT", "TEXTAREA", "SELECT"]) {
    const field = on(tag, { byKeys: false, typing: true });
    for (const key of ["Enter", "b", "/", "ArrowRight"])
      expect(isForControl(field, key)).toBe(true);
    expect(isForControl(field, "Escape")).toBe(false);
  }
});

test("a slider keeps the keys that move it, and no letters", () => {
  const slider = on("INPUT");
  for (const key of ["ArrowRight", "Home", "PageUp"]) expect(isForControl(slider, key)).toBe(true);
  for (const key of ["l", "b", "/"]) expect(isForControl(slider, key)).toBe(false);
});

test("a menu keeps every key but Escape", () => {
  for (const tag of ["DIV", "BUTTON"]) {
    const there = on(tag, { byKeys: false, inPopover: true, inMenu: true });
    for (const key of ["ArrowRight", "d", "/", "Enter"])
      expect(isForControl(there, key)).toBe(true);
    expect(isForControl(there, "Escape")).toBe(false);
  }
});

test("beside the light, the tools and the pages the shortcuts still work", () => {
  const there = on("BUTTON", { byKeys: false, inPopover: true });
  for (const key of ["l", "b", "f", "+", "0", "/"]) expect(isForControl(there, key)).toBe(false);
  for (const key of ["ArrowRight", "Enter", " ", "Home", "Tab"])
    expect(isForControl(there, key)).toBe(true);
});

test("while a dialog is open the engine hears nothing", () => {
  for (const key of ["Enter", "ArrowRight", "Escape", "i"])
    expect(isForControl(on("BODY", { inDialog: true }), key)).toBe(true);
});
