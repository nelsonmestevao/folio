import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";

import { engineState, type Toast } from "./events.ts";
import { InkLayer } from "./ink.ts";
import { type Anchor, lineOf, type TypedNote } from "./typed.ts";
import { Typing } from "./typing.ts";

const PAGE = 3;
const layers: InkLayer[] = [];

const typed = (t: string): TypedNote => ({
  tool: "type",
  t,
  w: 0.02,
  pts: [0.1, 0.1, 0.5, 0.2],
  paper: [255, 240, 130],
});

/** The typewriter on a book, without its pages and its canvas. */
function typewriter(...notes: TypedNote[]) {
  const ink = new InkLayer("a-book", 1, null);
  layers.push(ink);
  for (const note of notes) ink.addStrokes(PAGE, [note]);
  const say = (toast: Partial<Toast>) =>
    engineState.set({ toast: { ...engineState.get().toast, ...toast } });
  const reader: Typing = Object.assign(Object.create(Typing.prototype), {
    ink,
    app: {
      invalidate() {},
      sounds: { play() {} },
      ui: {
        toast: (text: string, _ms: number, _done: null, action: Toast["action"] = null) =>
          say({ on: true, text, action }),
        hideToast: () => say({ on: false, action: null }),
        writing() {},
      },
    },
    zoomed: true,
    updateBar() {},
    dropPicked() {},
    pagePx: () => null,
    undo: () => void ink.undo(),
  });
  return { ink, reader, words: () => (ink.marks.get(PAGE) ?? []).map((s) => s.t) };
}

const offered = () => engineState.get().toast.action === "undo-note";

const real = globalThis.document;
beforeAll(() => {
  Object.assign(globalThis, { document: { hidden: false } });
});
afterEach(() => {
  // (nothing is saved: there is no database here)
  for (const layer of layers) for (const timer of layer.saveTimers.values()) clearTimeout(timer);
  layers.length = 0;
  const { toast } = engineState.get();
  engineState.set({ typing: null, toast: { ...toast, on: false, text: "", action: null } });
});
afterAll(() => {
  Object.assign(globalThis, { document: real });
});

test("a deleted note comes back with the words that were just typed", () => {
  const one = typed("one");
  const { ink, reader, words } = typewriter(one, typed("two"));
  reader.openNote(PAGE, one);
  ink.retype(typed("one more"));
  reader.deleteNote();
  expect(words()).toEqual(["two"]);
  expect(engineState.get().toast).toMatchObject({ on: true, text: "Note deleted" });
  expect(offered()).toBe(true);

  reader.restoreNote();
  expect(words().toSorted()).toEqual(["one more", "two"]);
  expect(offered()).toBe(false);
});

test("a new note that was never saved comes back too", () => {
  const { reader, words } = typewriter();
  reader.openNote(PAGE, null, typed("Hm"));
  reader.deleteNote();
  expect(words()).toEqual([]);
  reader.restoreNote();
  expect(words()).toEqual(["Hm"]);
});

test("a note that was emptied comes back with its old words", () => {
  const one = typed("one");
  const { ink, reader, words } = typewriter(one);
  reader.openNote(PAGE, one);
  ink.retype(typed(" "));
  reader.deleteNote();
  expect(words()).toEqual([]);
  reader.restoreNote();
  expect(words()).toEqual(["one"]);
});

test("a new note without words goes without a message", () => {
  const { ink, reader } = typewriter(typed("one"));
  reader.openNote(PAGE, null, typed(""));
  reader.deleteNote();
  expect(offered()).toBe(false);
  expect(ink.count()).toBe(1);
});

test("Undo never takes back something newer than the deleted note", () => {
  const one = typed("one");
  const { ink, reader, words } = typewriter(one);
  reader.openNote(PAGE, one);
  reader.deleteNote();
  ink.addStrokes(PAGE, [typed("newer")]);
  reader.restoreNote();
  expect(words()).toEqual(["newer"]);
  expect(offered()).toBe(false);
});

test("the offer goes when another note is opened, or the note is back already", () => {
  const [one, two] = [typed("one"), typed("two")];
  const { reader, words } = typewriter(one, two);
  reader.openNote(PAGE, one);
  reader.deleteNote();
  reader.openNote(PAGE, two);
  expect(offered()).toBe(false);

  reader.deleteNote();
  expect(offered()).toBe(true);
  reader.undo();
  reader.followTyping();
  expect(offered()).toBe(false);
  reader.restoreNote();
  expect(words()).toEqual(["two"]);
});

test("another message is left alone when the offer goes", () => {
  const one = typed("one");
  const { reader } = typewriter(one);
  reader.openNote(PAGE, one);
  reader.deleteNote();
  reader.app.ui.toast("Copied");
  reader.withdrawUndo();
  expect(engineState.get().toast).toMatchObject({ on: true, text: "Copied" });
});

test("the line under the words stays when their note is deleted", () => {
  const anchor: Anchor = [[0, 0.2, 0.4, 0.3, 0.42, false]];
  const one = { ...typed("one"), anchor };
  const { ink, reader } = typewriter(one);
  reader.openNote(PAGE, one);
  reader.deleteNote();
  expect(ink.marks.get(PAGE)).toEqual([lineOf(anchor, one.paper!)]);
  expect(offered()).toBe(true);
  reader.restoreNote();
  expect(ink.marks.get(PAGE)).toEqual([one]);
});
