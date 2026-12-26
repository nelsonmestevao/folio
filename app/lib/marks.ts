// The strokes of one page: whether two are the same, what the server would refuse, and how two versions of a page are
// joined, so that nothing drawn is lost. Something erased may come back, but only after a save without an answer.

import type { Stroke } from "./strokes";

/**
 * The most that a page may take, as JSON. The server's limit is 5 MiB
 * (Folio.Annotations.Strokes), and it may write a number a little longer.
 */
export const MAX_PAGE_BYTES = 4.75 * 1024 * 1024;

const TOOLS = ["pen", "pencil", "pink", "yellow", "type", "under"];
const KEYS = [
  "tool",
  "pts",
  "w",
  "c",
  "a",
  "tip",
  "wf",
  "gf",
  "g",
  "t",
  "paper",
  "fold",
  "hand",
  "bold",
  "italic",
  "under",
  "origin",
  "anchor",
] as const;
const MAX_NUMBER = 1000;
const MAX_WORD_BYTES = 10_000;

const encoder = new TextEncoder();

/** What a stroke is, whichever order its keys stand in. */
const keyOf = (stroke: Stroke) => JSON.stringify(KEYS.map((key) => stroke[key] ?? null));

export const bytesOf = (strokes: Stroke[]) => encoder.encode(JSON.stringify(strokes)).length;

/** The same strokes in the same order? */
export function sameMarks(a: Stroke[], b: Stroke[]) {
  return a.length === b.length && a.every((s, i) => s === b[i] || keyOf(s) === keyOf(b[i]!));
}

/**
 * Two versions of a page that both began as `base`: what is on `theirs`, less what we erased, and then what we added.
 * Equal strokes are there once. Where a stroke is on both sides, the object is ours.
 */
export function join(base: Stroke[], mine: Stroke[], theirs: Stroke[]): Stroke[] {
  const before = new Set(base.map(keyOf));
  const ours = new Map(mine.map((s) => [keyOf(s), s]));
  const out = new Map<string, Stroke>();
  for (const s of theirs) {
    const key = keyOf(s);
    if (ours.has(key) || !before.has(key)) out.set(key, ours.get(key) ?? s);
  }
  for (const [key, s] of ours) if (!before.has(key)) out.set(key, s);
  return [...out.values()];
}

/** A page that someone changed here. */
export type Change = {
  /** As it was on the server before */
  base: Stroke[];
  /** What went out, while nobody knows whether it arrived */
  sent: Stroke[] | null;
  /** As it should be */
  strokes: Stroke[];
  /** What was erased here: only this is taken off the server's page */
  gone?: Stroke[];
  /** What has to stay although it was in a base: a save of ours may have taken it away, or may yet */
  kept?: Stroke[];
};

/** `list` without `others` */
export function without(list: Stroke[], others: Stroke[]) {
  const not = new Set(others.map(keyOf));
  return not.size ? list.filter((s) => !not.has(keyOf(s))) : list;
}
/** Are some of them in both? */
export const meet = (a: Stroke[], b: Stroke[]) => b.length > 0 && without(a, b).length < a.length;

/** Both, each stroke once. Where `mine` has it too, the object is that one: undo finds it by that. */
export function union(a: Stroke[], b: Stroke[], mine: Stroke[] = a) {
  const own = new Map(mine.map((s) => [keyOf(s), s]));
  const all = new Map([...a, ...b].map((s) => [keyOf(s), s]));
  return [...all].map(([key, s]) => own.get(key) ?? s);
}

/** What has to stay, with what the save that is on its way leaves out. */
export const keptOf = ({ base, sent, kept = [] }: Change) =>
  sent ? union(kept, without(base, sent)) : kept;

/** Those of our strokes that a page can lack without anyone having erased them */
const ours = (change: Change) => without(change.strokes, without(change.base, keptOf(change)));

/**
 * What the page should be, now that it is `theirs` on the server.
 *
 * THE RULE. A stroke of ours that is missing there counts as erased by someone else only if both are true:
 *   1. it is in `base`: we have seen it on the server, and
 *   2. it is not in `kept`, and `sent` does not leave it out: no save of ours can have taken it away.
 * In every other case it stays. That other strokes of a save are there proves nothing: they can have got there another way.
 * So an erased stroke can come back when an answer was lost. A drawn one is never lost.
 *
 * The other way round, a stroke that is there and that we lack is taken off only if it was erased here (`gone`).
 */
export const reconcile = (change: Change, theirs: Stroke[]) =>
  union(without(theirs, without(change.gone ?? [], change.strokes)), ours(change), change.strokes);

/**
 * A change that a closed tab left, on top of `own` of the same page. Either may have the older base, so all that is new in
 * the one that was left stays, whatever our base says. What it erased goes, unless it is new here.
 */
export function merge(own: Change, left: Change): Required<Omit<Change, "base" | "sent">> {
  const added = ours(left);
  const gone = without(left.gone ?? [], ours(own));
  const strokes = union(without(own.strokes, gone), added);
  return {
    strokes,
    gone: without([...(own.gone ?? []), ...gone], strokes),
    kept: union(union(own.kept ?? [], keptOf(left)), added),
  };
}

/**
 * What an app left behind that is older than some kinds of strokes (`unknown`: the tools it didn't know). It dropped the
 * ones it was given, and took that for something you had erased. It could not erase one, so all of them stay.
 */
export function rescue<T extends Change>(left: T, unknown: Stroke["tool"][]): T {
  const lost = left.base.filter((s) => unknown.includes(s.tool));
  if (!lost.length) return left;
  return {
    ...left,
    strokes: union(left.strokes, lost),
    gone: without(left.gone ?? [], lost),
    kept: union(left.kept ?? [], lost),
  };
}

const good = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= MAX_NUMBER;

/**
 * The strokes without what the server would refuse. One bad number would keep the whole page from being saved, for good:
 * so a bad point goes, and a stroke only when nothing of it is left.
 */
export function clean(strokes: (Stroke | null)[]): Stroke[] {
  return strokes.flatMap((s) => {
    if (!s) return [];
    return fine(s) ? [s] : mend(s);
  });
}

const between0 = (n: unknown, high: number) => good(n) && n >= 0 && n <= high;
const GRADES = ["2H", "HB", "2B", "4B"];
const TIPS = ["round", "chisel", "across"];
const color = (c: unknown) =>
  Array.isArray(c) && c.length === 3 && c.every((n) => between0(n, 255));
/** Half of a letter that takes two units. The server can't read JSON with one in it. */
const HALF = /\p{Surrogate}/gu;
export const wholeLetters = (text: string) => text.replace(HALF, "");
const words = (t: unknown) =>
  typeof t === "string" && encoder.encode(t).length <= MAX_WORD_BYTES && wholeLetters(t) === t;

/** What may be left out, and when it is good. */
const emphasis = (u: unknown) => u === true || (typeof u === "string" && /^[01]{1,2000}$/.test(u));
const EXTRAS = {
  c: color,
  a: (a: unknown) => between0(a, 1),
  tip: (t: unknown) => TIPS.includes(t as string),
  g: (g: unknown) => GRADES.includes(g as string),
  t: words,
  paper: color,
  fold: (f: unknown) => typeof f === "boolean",
  hand: (h: unknown) => typeof h === "boolean",
  bold: emphasis,
  italic: emphasis,
  under: emphasis,
  anchor: (lines: unknown) =>
    Array.isArray(lines) &&
    lines.length > 0 &&
    lines.every(
      (line) =>
        Array.isArray(line) &&
        line.length === 6 &&
        Number.isInteger(line[0]) &&
        between0(line[0], MAX_NUMBER) &&
        line.slice(1, 5).every((x) => between0(x, 1)) &&
        line[1] < line[3] &&
        line[2] < line[4] &&
        typeof line[5] === "boolean",
    ),
  origin: (o: unknown) =>
    Array.isArray(o) && o.length === 4 && o.every((x) => between0(x, 1)) && o[0] < o[2] && o[3] > 0,
};

/** A typed note has two corners and says something. A line has two corners, its colour and its words' boxes. Nothing else has a paper. */
const typedKeys = ["paper", "fold", "hand", "bold", "italic", "under", "origin", "anchor"] as const;
const lineKeys = ["tool", "pts", "w", "c", "anchor"];
const whole = (s: Stroke) =>
  s.tool === "type"
    ? s.pts.length === 4 && !!s.t?.trim() && (!s.anchor || !!s.paper)
    : s.tool === "under"
      ? s.pts.length === 4 && !!s.c && !!s.anchor && Object.keys(s).every((k) => isOf(lineKeys, k))
      : typedKeys.every((key) => s[key] === undefined);

const numbers = (list: unknown) => list === undefined || (Array.isArray(list) && list.every(good));

function fine(s: Stroke) {
  return (
    TOOLS.includes(s.tool) &&
    between0(s.w, MAX_NUMBER) &&
    Array.isArray(s.pts) &&
    s.pts.length >= 2 &&
    s.pts.length % 2 === 0 &&
    s.pts.every(good) &&
    numbers(s.wf) &&
    numbers(s.gf) &&
    Object.keys(s).every((key) => (KEYS as readonly string[]).includes(key)) &&
    Object.entries(EXTRAS).every(([key, ok]) => {
      const value = s[key as keyof typeof EXTRAS];
      return value === undefined || ok(value);
    }) &&
    whole(s)
  );
}

const isOf = (keys: readonly string[], key: string) => keys.includes(key);

function mend(s: Stroke): Stroke[] {
  if (!TOOLS.includes(s.tool) || !between0(s.w, MAX_NUMBER) || !Array.isArray(s.pts)) return [];
  const kept = [];
  for (let i = 0; 2 * i + 1 < s.pts.length; i++)
    if (good(s.pts[2 * i]) && good(s.pts[2 * i + 1])) kept.push(i);
  if (!kept.length) return [];

  const out: Record<string, unknown> = {
    tool: s.tool,
    pts: kept.flatMap((i) => [s.pts[2 * i], s.pts[2 * i + 1]]),
    w: s.w,
  };
  for (const key of ["wf", "gf"] as const) {
    const list = s.tool === "under" ? null : s[key];
    if (Array.isArray(list)) out[key] = kept.map((i) => (good(list[i]) ? list[i] : 1));
  }
  for (const [key, ok] of Object.entries(EXTRAS)) {
    if (s.tool === "under" ? !lineKeys.includes(key) : s.tool !== "type" && isOf(typedKeys, key))
      continue;
    const value = s[key as keyof typeof EXTRAS];
    if (value !== undefined && ok(value)) out[key] = value;
  }
  // (a letter takes at most 3 bytes for each unit that `slice` counts)
  if (typeof s.t === "string" && out.t === undefined && s.tool !== "under")
    out.t = wholeLetters(s.t.slice(0, Math.floor(MAX_WORD_BYTES / 3)));
  if (!out.paper && s.tool === "type") delete out.anchor;
  return whole(out as Stroke) ? [out as Stroke] : [];
}
