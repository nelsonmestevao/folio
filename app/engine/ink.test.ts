import { afterAll, afterEach, beforeAll, expect, test } from "bun:test";

import { type Drawer, InkLayer, makeStroke, strokePolygons } from "./ink.ts";
import { type Line, lineOf, type TypedNote } from "./typed.ts";
import type { Stroke } from "./types.ts";

const PAGE = 3;
const layers: InkLayer[] = [];

/** The ink of a book whose pages are as wide as they are high. */
function ink() {
  const told: number[] = [];
  const layer = new InkLayer("a-book", 1, (page) => told.push(page));
  layers.push(layer);
  return { layer, told };
}

/** Writes a line across the page at height v. */
function write(layer: InkLayer, tool: Drawer, v: number, page = PAGE) {
  layer.begin(page, tool, 0.2, v);
  for (const u of [0.3, 0.4, 0.5]) layer.extend(u, v);
  layer.end();
}

/** How far a stroke's outlines reach: [left, right, top, bottom]. */
function reach(stroke: Stroke, size: number) {
  const all = strokePolygons(stroke, size, size).flat();
  const xs = all.filter((_, i) => i % 2 === 0);
  const ys = all.filter((_, i) => i % 2 === 1);
  return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
}

// (saving asks whether the page is out of sight)
const real = globalThis.document;
beforeAll(() => {
  Object.assign(globalThis, { document: { hidden: false } });
});
afterEach(() => {
  // (nothing is saved: there is no database here)
  for (const layer of layers) for (const timer of layer.saveTimers.values()) clearTimeout(timer);
  layers.length = 0;
});
afterAll(() => {
  Object.assign(globalThis, { document: real });
});

test("a stroke has a width for each of its points, and begins and ends where the pen did", () => {
  const { layer } = ink();
  write(layer, "pen", 0.5);

  const [stroke] = layer.marks.get(PAGE)!;
  expect(stroke.tool).toBe("pen");
  expect(stroke.tip).toBe("round");
  expect(stroke.pts.slice(0, 2)).toEqual([0.2, 0.5]);
  expect(stroke.pts.slice(-2)).toEqual([0.5, 0.5]);
  expect(stroke.wf).toHaveLength(stroke.pts.length / 2);
  expect(stroke.gf).toBeUndefined();
});

test("a pencil's stroke also says how much of the paper it covers", () => {
  const { layer } = ink();
  write(layer, "pencil", 0.5);

  const [stroke] = layer.marks.get(PAGE)!;
  expect(stroke.g).toBeDefined();
  expect(stroke.gf).toHaveLength(stroke.pts.length / 2);
});

test("a tap leaves a dot", () => {
  const { layer } = ink();
  layer.begin(PAGE, "pen", 0.4, 0.6);
  layer.end();

  const [stroke] = layer.marks.get(PAGE)!;
  expect(stroke.pts).toEqual([0.4, 0.6, 0.4005, 0.6]);
  expect(stroke.wf).toHaveLength(2);
});

test("a round tip reaches as far to every side, a chisel stands high", () => {
  const line = { pts: [0.2, 0.5, 0.8, 0.5], wf: [1, 1], w: 0.1 };
  const pen = reach({ ...makeStroke("pen"), ...line }, 1000);
  // (its round ends are drawn with a few corners)
  [150, 850, 450, 550].forEach((edge, i) => expect(Math.abs(pen[i] - edge)).toBeLessThan(2));

  const chisel = reach({ ...makeStroke("yellow"), ...line, tip: "chisel" }, 1000);
  expect(chisel[3] - chisel[2]).toBeGreaterThan(2 * (200 - chisel[0]));
});

test("a stroke that is broken off leaves nothing", () => {
  const { layer } = ink();
  layer.begin(PAGE, "pen", 0.2, 0.5);
  layer.extend(0.4, 0.5);
  layer.cancel();

  expect(layer.count()).toBe(0);
  expect(layer.undo()).toBeNull();
});

test("undo takes the last stroke back, redo writes it again", () => {
  const { layer, told } = ink();
  write(layer, "pen", 0.3);
  write(layer, "pencil", 0.6, PAGE + 1);
  const [first] = layer.marks.get(PAGE)!;
  told.length = 0;

  expect(layer.undo()).toBe(PAGE + 1);
  expect(layer.pagesWithMarks()).toEqual([PAGE]);
  expect(layer.undo()).toBe(PAGE);
  expect(layer.count()).toBe(0);
  expect(layer.undo()).toBeNull();

  expect(layer.redo()).toBe(PAGE);
  expect(layer.marks.get(PAGE)).toEqual([first]);
  expect(told).toEqual([PAGE + 1, PAGE, PAGE]);
});

test("undo brings back what was rubbed out, and only that stroke goes", () => {
  const { layer } = ink();
  write(layer, "pen", 0.3);
  write(layer, "pen", 0.7);
  const [upper, lower] = layer.marks.get(PAGE)!;

  expect(layer.eraseAt(PAGE, 0.35, 0.5)).toBe(0);
  expect(layer.eraseAt(PAGE, 0.35, 0.3)).toBe(1);
  expect(layer.marks.get(PAGE)).toEqual([lower]);

  layer.undo();
  expect(layer.marks.get(PAGE)).toEqual([lower, upper]);
  layer.redo();
  expect(layer.marks.get(PAGE)).toEqual([lower]);
});

test("a new stroke ends what could be done again", () => {
  const { layer } = ink();
  write(layer, "pen", 0.3);
  layer.undo();
  write(layer, "pen", 0.7);

  expect(layer.redo()).toBeNull();
  expect(layer.count()).toBe(1);
});

test("a page that changed on the server keeps what was drawn and erased here since", () => {
  const { layer, told } = ink();
  write(layer, "pen", 0.1);
  write(layer, "pen", 0.2);
  const was = [...layer.marks.get(PAGE)!];
  layer.eraseAt(PAGE, 0.3, 0.1);
  write(layer, "pen", 0.3);
  const [kept, fresh] = layer.marks.get(PAGE)!;
  const theirs = makeStroke("pencil");
  theirs.pts = [0.5, 0.5, 0.6, 0.5];
  told.length = 0;

  layer.adopt(PAGE, was, [...structuredClone(was), theirs]);

  expect(layer.marks.get(PAGE)).toEqual([kept, theirs, fresh]);
  expect(layer.marks.get(PAGE)![0]).toBe(kept); // (undo knows a stroke by its object)
  expect(told).toEqual([PAGE]);
});

test("a stroke that is still being written when the app is put away is kept", () => {
  const { layer } = ink();
  layer.begin(PAGE, "pen", 0.2, 0.5);
  layer.extend(0.4, 0.5);
  layer.saveNow();
  expect(layer.marks.get(PAGE)).toHaveLength(1);
  expect(layer.saveTimers.size).toBe(0);
  layer.extend(0.5, 0.5); // (the pen is still down)
  layer.end();
  expect(layer.marks.get(PAGE)).toHaveLength(1);
});

const typed = (t: string, more: Partial<TypedNote> = {}): TypedNote => ({
  tool: "type",
  t,
  w: 0.02,
  pts: [0.1, 0.1, 0.5, 0.2],
  ...more,
});

test("a note is among the marks once it is typed, and not letter by letter", () => {
  const { layer } = ink();
  layer.type(PAGE, null, typed(""));
  layer.retype(typed("H"));
  layer.retype(typed("Hm"));
  expect(layer.count()).toBe(0);
  expect(layer.shown(PAGE)).toEqual([typed("Hm")]);

  layer.endTyping();
  expect(layer.marks.get(PAGE)).toEqual([typed("Hm")]);
  expect(layer.undo()).toBe(PAGE);
  expect(layer.count()).toBe(0);
  layer.redo();
  expect(layer.marks.get(PAGE)).toEqual([typed("Hm")]);
});

test("a note with nothing on it leaves nothing", () => {
  const { layer } = ink();
  layer.type(PAGE, null, typed(" \n"));
  layer.endTyping();
  expect(layer.count()).toBe(0);
  expect(layer.undo()).toBeNull();
});

test("a note that is changed keeps its place among the strokes, and undo brings its old words back", () => {
  const { layer } = ink();
  layer.addStrokes(PAGE, [typed("one"), typed("two")]);
  const [one, two] = layer.marks.get(PAGE) as TypedNote[];
  layer.type(PAGE, one, one);
  layer.retype(typed("ONE"));
  layer.endTyping();
  expect(layer.marks.get(PAGE)).toEqual([typed("ONE"), two]);
  layer.undo();
  expect(layer.marks.get(PAGE)).toEqual([one, two]);
  layer.redo();
  expect(layer.marks.get(PAGE)).toEqual([typed("ONE"), two]);
});

test("a note that was only looked at is no change", () => {
  const { layer } = ink();
  layer.addStrokes(PAGE, [typed("one")]);
  const list = layer.marks.get(PAGE)!;
  layer.type(PAGE, list[0] as TypedNote, list[0] as TypedNote);
  layer.endTyping();
  expect(layer.marks.get(PAGE)).toBe(list);
});

test("a note whose words are taken away goes, and undo brings it back", () => {
  const { layer } = ink();
  layer.addStrokes(PAGE, [typed("one")]);
  const [one] = layer.marks.get(PAGE) as TypedNote[];
  layer.type(PAGE, one, one);
  layer.retype(typed(""));
  layer.endTyping();
  expect(layer.count()).toBe(0);
  layer.undo();
  expect(layer.marks.get(PAGE)).toEqual([one]);
});

test("a note that is being typed when the app is put away is kept once, and typing goes on", () => {
  const { layer } = ink();
  layer.type(PAGE, null, typed("Hm"));
  layer.saveNow();
  expect(layer.marks.get(PAGE)).toEqual([typed("Hm")]);
  layer.retype(typed("Hmm"));
  layer.endTyping();
  expect(layer.marks.get(PAGE)).toEqual([typed("Hmm")]);
});

test("resizing a Post-it previews the new box without saving it until the drop", () => {
  const { layer } = ink();
  const note = typed("Question", {
    paper: [255, 240, 130],
    anchor: [[0, 0.2, 0.4, 0.3, 0.42, false]],
  });
  const preview = { ...note, pts: [0.2, 0.2, 0.5, 0.3] };
  layer.type(PAGE, null, note);
  layer.retype(preview, true);
  expect(layer.shown(PAGE)).toEqual([preview]);
  expect(layer.papers(PAGE)).toEqual([{ x0: 0.2, y0: 0.2, x1: 0.5, y1: 0.3 }]);
  layer.saveNow();
  expect(layer.marks.get(PAGE)).toEqual([note]);
  layer.retype(preview);
  layer.endTyping();
  expect(layer.marks.get(PAGE)).toEqual([preview]);
});

test("underlines across pages go and come back with their Post-it", () => {
  const { layer, told } = ink();
  const note = typed("Question", {
    paper: [255, 240, 130],
    anchor: [
      [0, 0.2, 0.4, 0.3, 0.42, false],
      [1, 0.1, 0.1, 0.2, 0.2, true],
    ],
  });
  layer.addStrokes(PAGE, [note]);
  expect(layer.linkedNote(PAGE, 0.25, 0.41)?.note).toBe(note);
  expect(layer.linkedNote(PAGE + 1, 0.15, 0.15)).toEqual({ page: PAGE, note });
  told.length = 0;
  layer.swap(PAGE, note, null);
  expect(told).toContain(PAGE + 1);
  expect(layer.linkedNote(PAGE + 1, 0.15, 0.15)).toBeNull();
  layer.undo();
  expect(layer.linkedNote(PAGE + 1, 0.15, 0.15)?.note).toBe(note);
});

test("a note that another device erased while it was open here is kept with what was typed", () => {
  const { layer } = ink();
  layer.addStrokes(PAGE, [typed("one")]);
  const [one] = layer.marks.get(PAGE) as TypedNote[];
  layer.type(PAGE, one, one);
  layer.adopt(PAGE, [one], []);
  layer.retype(typed("ONE"));
  layer.endTyping();
  expect(layer.marks.get(PAGE)).toEqual([typed("ONE")]);
});

test("the eraser takes a typed note anywhere on it, and a folded one only at its tab", () => {
  const { layer } = ink();
  layer.addStrokes(PAGE, [typed("one"), typed("two", { paper: [1, 2, 3], fold: true })]);
  expect(layer.noteAt(PAGE, 0.45, 0.18)?.t).toBe("one");
  expect(layer.noteAt(PAGE, 0.11, 0.11)?.t).toBe("two"); // (it lies on top)
  expect(layer.eraseAt(PAGE, 0.45, 0.18)).toBe(1);
  expect(layer.marks.get(PAGE)!.map((s) => s.t)).toEqual(["two"]);
  expect(layer.eraseAt(PAGE, 0.11, 0.11)).toBe(0); // (a post-it goes by its bin)
});

const LINE: Line = lineOf([[0, 0.2, 0.4, 0.3, 0.42, false]], [255, 186, 104]);

test("a line under words stays when its note is emptied or never written", () => {
  const { layer } = ink();
  layer.addStrokes(PAGE, [LINE]);
  expect(layer.lineAt(PAGE, 0.25, 0.41)).toEqual({ page: PAGE, line: LINE });
  const paper = LINE.c;
  const { anchor } = LINE;

  layer.type(PAGE, LINE, typed("", { paper, anchor }));
  layer.endTyping();
  expect(layer.marks.get(PAGE)).toEqual([LINE]);
  expect(layer.undoStack).toHaveLength(1);

  layer.type(PAGE, LINE, typed("Why?", { paper, anchor }));
  layer.endTyping();
  const [note] = layer.marks.get(PAGE) as TypedNote[];
  expect(note.t).toBe("Why?");
  expect(layer.lineAt(PAGE, 0.25, 0.41)).toBeNull();
  expect(layer.linkedNote(PAGE, 0.25, 0.41)?.note).toBe(note);

  layer.type(PAGE, note, { ...note, t: " " });
  layer.endTyping();
  expect(layer.marks.get(PAGE)).toEqual([LINE]);
});

test("the eraser takes a line where it is drawn, and not the words over it", () => {
  const { layer } = ink();
  layer.addStrokes(PAGE, [LINE]);
  expect(layer.eraseAt(PAGE, 0.25, 0.37)).toBe(0);
  expect(layer.eraseAt(PAGE, 0.25, 0.425)).toBe(1);
});
