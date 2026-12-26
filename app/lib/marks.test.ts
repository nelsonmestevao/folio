import { expect, test } from "bun:test";

import { bytesOf, clean, join, keptOf, merge, reconcile, rescue, sameMarks } from "./marks";
import type { Stroke } from "./strokes";

const s = (n: number, more: Partial<Stroke> = {}): Stroke => ({
  tool: "pen",
  w: 0.002,
  pts: [n, 0.5],
  ...more,
});
const [a, b, x, y, z] = [1, 2, 3, 4, 5].map((n) => s(n / 10));

/** As the server gives it back: its keys in another order, and each one a new object. */
const back = (strokes: Stroke[]): Stroke[] =>
  strokes.map((stroke) => {
    const turned = Object.entries(structuredClone(stroke)).reverse();
    return Object.fromEntries(turned) as Stroke;
  });

test("strokes are the same by what is in them, not by the order of their keys", () => {
  expect(
    sameMarks([a, s(0.7, { c: [1, 2, 3], a: 0.5 })], back([a, s(0.7, { c: [1, 2, 3], a: 0.5 })])),
  ).toBe(true);
  expect(sameMarks([a], [b])).toBe(false);
  expect(sameMarks([a], [a, b])).toBe(false);
  expect(sameMarks([s(0.1, { t: "one" })], [s(0.1, { t: "two" })])).toBe(false);
});

test("what either side added is there after a join", () => {
  expect(join([a], [a, x], back([a, y]))).toEqual([a, y, x]);
});

test("what either side erased is gone after a join", () => {
  expect(join([a, b, x], [a, x], back([b, x]))).toEqual([x]);
});

test("the same stroke added on both sides is there once", () => {
  expect(join([], [x, y], back([x]))).toEqual([x, y]);
});

test("a join keeps our own objects, so that undo still finds them", () => {
  const joined = join([a], [a, x], back([a, x, y]));
  expect(joined[0]).toBe(a);
  expect(joined[1]).toBe(x);
});

test("no stroke of a save proves that it arrived: what is missing of it stays", () => {
  const change = { base: [a], sent: [a, x], strokes: [a, x, y] };
  expect(reconcile(change, back([a, z]))).toEqual([a, z, x, y]);
  expect(reconcile(change, back([a, x, z]))).toEqual([a, x, z, y]);
  expect(reconcile({ ...change, sent: [a, x, y] }, back([a, y]))).toEqual([a, y, x]);
});

test("what someone else erased goes, unless a save of ours can have taken it away", () => {
  const change = { base: [a, b], sent: null, strokes: [a, b, x] };
  expect(reconcile(change, back([a]))).toEqual([a, x]);
  expect(reconcile({ ...change, sent: [a] }, back([a]))).toEqual([a, b, x]);
  expect(reconcile({ ...change, kept: [b] }, back([a]))).toEqual([a, b, x]);
  expect(reconcile({ ...change, sent: [a, b] }, back([a]))).toEqual([a, x]);
});

test("only what was erased here is taken off", () => {
  const change = { base: [a], sent: [a, x], strokes: [a], gone: [x] };
  expect(reconcile(change, back([a, x, y]))).toEqual([a, y]);
  // (b was erased by someone else, who put it back)
  expect(reconcile({ base: [a], sent: null, strokes: [a, x] }, back([a, b]))).toEqual([a, b, x]);
});

test("a stroke put back after it was erased stays, whether or not the erasing arrived", () => {
  const change = { base: [a, b], sent: [a], strokes: [a, b] };
  expect(reconcile(change, back([a, z]))).toEqual([a, z, b]);
  expect(reconcile(change, back([a, b, z]))).toEqual([a, b, z]);
});

test("what a closed tab left goes on top of an older page, and of a newer one", () => {
  const left = { base: [a, b], sent: null, strokes: [a, x], gone: [b] };
  const none = { sent: null, gone: [], kept: [] };
  // (`a` was not heard of yet. It is on the server, so it is neither new nor erased.)
  expect(merge({ ...none, base: [], strokes: [y] }, left)).toEqual({
    strokes: [y, x],
    gone: [b],
    kept: [x],
  });
  expect(merge({ ...none, base: [a, b, z], strokes: [a, b, z] }, left).strokes).toEqual([a, z, x]);
  // (put back there, on a page where it had been erased: our base still has it)
  const back = { base: [], sent: null, strokes: [a] };
  expect(merge({ ...none, base: [a], strokes: [a] }, back)).toMatchObject({ kept: [a] });
  // (its save may still take b away)
  const slow = { base: [a, b], sent: [a], strokes: [a], gone: [b] };
  expect(merge({ ...none, base: [], strokes: [b] }, slow)).toMatchObject({
    strokes: [b],
    kept: [b],
  });
  // (erased there, and new here)
  expect(merge({ ...none, base: [], strokes: [b] }, left).strokes).toEqual([b, x]);
});

test("what has to stay is listed once, however often it is said", () => {
  expect(keptOf({ base: [a, b], sent: [a], strokes: [a, b], kept: [b] })).toEqual([b]);
  const left = { base: [], sent: null, strokes: [x], kept: [x] };
  expect(merge({ base: [], sent: null, strokes: [], kept: [x] }, left).kept).toEqual([x]);
});

test("nothing was sent yet: we join from what we began with", () => {
  expect(
    reconcile({ base: [a, b], sent: null, strokes: [b, x], gone: [a] }, back([a, b, y])),
  ).toEqual([b, y, x]);
});

test("a number that is none is mended, and a stroke with nothing left is dropped", () => {
  const bad = s(0.1, { pts: [0.1, 0.2, NaN, 0.3, 0.4, 0.5], wf: [1, 0.9, NaN] });
  expect(clean([bad])).toEqual([s(0.1, { pts: [0.1, 0.2, 0.4, 0.5], wf: [1, 1] })]);
  expect(clean([s(NaN), s(0.1, { w: Infinity })])).toEqual([]);
  expect(
    clean([{ ...a, extra: 1 } as Stroke, { ...a, tool: "brush" } as unknown as Stroke]),
  ).toEqual([a]);
});

test("words that are too long are cut, not dropped", () => {
  const [stroke] = clean([s(0.1, { t: "é".repeat(9_000) })]);
  expect(stroke!.t).toBe("é".repeat(3_333));
});

test("a good stroke is left as it is", () => {
  expect(clean([a])[0]).toBe(a);
});

test("the size is counted in bytes, not letters", () => {
  expect(bytesOf([s(0.1, { t: "é" })]) - bytesOf([s(0.1, { t: "e" })])).toBe(1);
});

test("half a letter in the words of a highlight goes, and the highlight stays", () => {
  const lit = (t: string): Stroke => ({ tool: "pink", w: 0.02, pts: [0.1, 0.1, 0.2, 0.1], t });
  expect(clean([lit("a\ud83d")])).toEqual([lit("a")]);
  expect(clean([lit("\ude00b")])).toEqual([lit("b")]);
  expect(clean([lit("a😀")])).toEqual([lit("a😀")]);
  // (one that is cut to length may be cut within a letter)
  const [long] = clean([lit("a" + "😀".repeat(5000))]);
  expect(long!.t).toEndWith("😀");
  expect(JSON.stringify(long)).not.toContain("\\ud83d");
});

const typed = (t: string, more: Partial<Stroke> = {}): Stroke => ({
  tool: "type",
  w: 0.02,
  pts: [0.1, 0.1, 0.4, 0.2],
  t,
  ...more,
});

test("a typed note goes out as it is, and a broken one not at all", () => {
  const notes = [typed("Hm"), typed("Yes", { paper: [255, 240, 130], fold: true })];
  expect(clean(notes)).toEqual(notes);
  expect(
    clean([typed(" "), typed("x", { pts: [0.1, 0.1] }), typed("y", { pts: [NaN, 0, 1, 1] })]),
  ).toEqual([]);
  expect(clean([typed("x", { paper: [1, 2, 999] })])).toEqual([typed("x")]);
  // (only a typed note lies on a paper)
  expect(clean([s(0.1, { paper: [1, 2, 3], fold: true })])).toEqual([a]);
});

test("typed notes that differ in their words, paper or fold are not the same", () => {
  const paper: Stroke["paper"] = [255, 240, 130];
  expect(sameMarks([typed("a")], [typed("b")])).toBe(false);
  for (const style of [
    { hand: true },
    { bold: "1" },
    { italic: true },
    { under: "1" },
    { origin: [0.02, 0.3, 0.12, 0.02] },
  ] as Partial<Stroke>[]) {
    expect(sameMarks([typed("a")], [typed("a", style)])).toBe(false);
    expect(clean([typed("a", style)])).toEqual([typed("a", style)]);
  }
  const linked = typed("a", { paper, anchor: [[0, 0.1, 0.2, 0.5, 0.3, false]] });
  expect(sameMarks([linked], [typed("a", { paper })])).toBe(false);
  expect(clean([linked])).toEqual([linked]);
  expect(clean([typed("a", { paper, anchor: [] })])).toEqual([typed("a", { paper })]);
  expect(sameMarks([typed("a")], [typed("a", { paper })])).toBe(false);
  expect(sameMarks([typed("a", { paper })], [typed("a", { paper, fold: true })])).toBe(false);
});

test("an app from before typed notes can't have erased one", () => {
  const note = typed("Hm");
  const left = { base: [a, note], sent: [x], strokes: [x], gone: [a, note] };
  const saved = rescue(left, ["type"]);
  expect(saved.strokes).toEqual([x, note]);
  expect(saved.gone).toEqual([a]);
  expect(reconcile(saved, back([a, note]))).toEqual([note, x]);
  expect(reconcile(saved, [])).toContainEqual(note);
});

const line = (more: Partial<Stroke> = {}): Stroke => ({
  tool: "under",
  w: 0,
  c: [255, 186, 104],
  pts: [0.1, 0.2, 0.5, 0.22],
  anchor: [[0, 0.1, 0.2, 0.5, 0.22, false]],
  ...more,
});

test("a line under words is kept as it is, and only when it has its words", () => {
  const good = line();
  expect(clean([good])[0]).toBe(good);
  expect(clean([line({ a: 0.5, t: "words" })])).toEqual([good]);
  expect(clean([line({ anchor: [] }), line({ c: undefined })])).toEqual([]);
});

test("an app from before lines can't have erased one", () => {
  const left = { base: [a, line()], sent: null, strokes: [x], gone: [a, line()] };
  const saved = rescue(left, ["under"]);
  expect(saved.strokes).toEqual([x, line()]);
  expect(saved.gone).toEqual([a]);
  expect(rescue(left, ["type"])).toBe(left);
});
