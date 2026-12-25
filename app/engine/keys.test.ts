import { expect, test } from "bun:test";

import { isForControl } from "./keys.ts";

const on = (tag: string, more: Partial<Parameters<typeof isForControl>[0]> = {}) => ({
  tag,
  byKeys: true,
  inDialog: false,
  inPopover: false,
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
    for (const key of ["Enter", "b", "/", "ArrowRight"])
      expect(isForControl(on(tag, { byKeys: false }), key)).toBe(true);
    expect(isForControl(on(tag, { byKeys: false }), "Escape")).toBe(false);
  }
});

test("with the focus in an open popover only Escape gets out", () => {
  for (const tag of ["DIV", "BUTTON"]) {
    const there = on(tag, { byKeys: false, inPopover: true });
    for (const key of ["ArrowRight", "d", "/", "Enter"])
      expect(isForControl(there, key)).toBe(true);
    expect(isForControl(there, "Escape")).toBe(false);
  }
});

test("while a dialog is open the engine hears nothing", () => {
  for (const key of ["Enter", "ArrowRight", "Escape", "i"])
    expect(isForControl(on("BODY", { inDialog: true }), key)).toBe(true);
});
