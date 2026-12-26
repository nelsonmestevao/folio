// A typed note goes on a blank part of the page or on a post-it. It is kept
// with the page's strokes (lib/strokes.ts), so it is saved and joined with them:
//   { tool: "type", t (its words), w (the letters' size, as a part of the page's width), c (the ink),
//     pts: [x0, y0, x1, y1] (its box), paper (a post-it's colour), anchor (its lines), fold (folded away) }
//
// Both faces break lines at the same letters so the words fit the same box on screen and in the PDF.

import { edited, lettersOf, longestLine, rowsOf } from "./note-text.ts";
import type { WordBox } from "./text.ts";
import type { Rgb, Stroke } from "./types.ts";

export type TypedNote = Stroke & { tool: "type"; t: string };
/** Corners of a box: shares of the page. */
export type Box = { x0: number; y0: number; x1: number; y1: number };
export const isTyped = (s: Stroke): s is TypedNote => s.tool === "type";

/** A line under words that has no note. With one, the note keeps the line as its `anchor`. */
export type Line = Stroke & { tool: "under"; c: Rgb; anchor: Anchor };
export const isLine = (s: Stroke): s is Line => s.tool === "under";
/** The colour of the line it draws under words: a post-it's is its paper's. */
export const lineColour = (s: Stroke) => (isLine(s) ? s.c : s.paper);

/** The letters' size, of a page 6 inches wide: 7 points in a margin, 9 on a post-it */
export const SIZE = { margin: 7 / 432, paper: 9 / 432 };
/** How many post-its a page takes: as many as its shader knows of (bookmats.ts) */
export const MOST = 12;
/** The most letters of one note. Its box is full long before. */
export const LONGEST = 2000;

const ADVANCE = 0.5995; // em: how wide each letter is
export const LEAD = 1.28; // em: from line to line
const PAD = 0.9; // em: a post-it's margin
const POST_IT = 21; // letters in a line of a post-it
const INITIAL_LINES = 4;
const NARROWEST = 6; // letters on a post-it
const EDGE = 0.014; // this far from the edge of the page
const TAB = { w: 0.062, h: 0.034 }; // a folded post-it, in widths of the page

const round4 = (x: number) => Math.round(x * 10000) / 10000;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

export const padOf = (s: Stroke) => (s.paper ? PAD * s.w : 0);
export const colsOf = (s: Stroke) =>
  Math.max(1, Math.floor((s.pts[2]! - s.pts[0]! - 2 * padOf(s)) / (ADVANCE * s.w)));

/** Vertical centre of the line containing the caret, in page coordinates. */
export function caretLine(s: TypedNote, offset: number, aspect: number) {
  const rows = rowsOf(s.t, colsOf(s));
  const line = rows.findLastIndex((row) => row.start <= offset);
  return s.pts[1]! + (padOf(s) + (line + 0.5) * LEAD * s.w) * aspect;
}

/** The native field measures in em. Its box scales with the page on screen. */
export function fieldOf(s: TypedNote) {
  return {
    width: (s.pts[2]! - s.pts[0]!) / s.w,
    pad: padOf(s) / s.w,
    lead: LEAD,
  };
}

/** (half a letter wider, so that rounding never takes one off) */
export const widthFor = (cols: number, w: number, pad: number) =>
  (cols + 0.5) * ADVANCE * w + 2 * pad;

/** On the page, grow up to the longest line the writer asked for. */
export function lineWidth(text: string, w: number) {
  return Math.max(4 * w, widthFor(longestLine(text), w, 0));
}

/** How high its words make it, as a part of the page's height. `aspect`: the page's width over its height. */
export function heightOf(s: TypedNote, aspect: number) {
  const n = rowsOf(s.t, colsOf(s)).length;
  const text = (n * LEAD * s.w + 2 * padOf(s)) * aspect;
  return s.paper ? Math.max(text, s.pts[3] - s.pts[1]) : text;
}

// ------------------------------------------------------------------ where it stands
/** All of the page: where a post-it can lie. */
export const wholePage = (aspect: number): Box => ({
  x0: EDGE,
  x1: 1 - EDGE,
  y0: EDGE * aspect,
  y1: 1 - EDGE * aspect,
});

/** The note with a box as high as its words, all of it in `room`. */
export function settled(s: TypedNote, room: Box, aspect: number): TypedNote {
  const [x0, y0, x1] = s.pts as [number, number, number];
  const [w, h] = [x1 - x0, heightOf(s, aspect)];
  const x = clamp(x0, room.x0, Math.max(room.x0, room.x1 - w));
  const y = clamp(y0, room.y0, Math.max(room.y0, room.y1 - h));
  return { ...s, pts: [x, y, x + w, y + h].map(round4) };
}

/** Start at the caret in a blank part of the page. */
export function begun(room: Box, v: number, ink: Rgb, aspect: number): TypedNote {
  const w = +SIZE.margin.toFixed(5);
  const y = v - 0.5 * LEAD * w * aspect;
  return settled({ tool: "type", t: "", w, c: ink, pts: [room.x0, y, room.x1, y] }, room, aspect);
}

export type Anchor = NonNullable<Stroke["anchor"]>;

/** Keep the selected lines with the note so moving or folding it leaves the underline in place. */
export function anchorOf(boxes: WordBox[], offset = 0): Anchor {
  const unit = (v: number) => clamp(v, 0, 1);
  const lines: Anchor = [];
  for (const { x0, x1, y0, y1, line } of boxes) {
    const l = unit(Math.min(x0, x1)),
      r = unit(Math.max(x0, x1));
    const t = unit(y0),
      b = unit(y1);
    if (l < r && t < b) lines.push([offset, l, t, r, b, !!line.down]);
  }
  return lines;
}

/** A line under these words, on its own. */
export function lineOf(anchor: Anchor, c: Rgb): Line {
  const here = anchor.filter(([offset]) => offset === anchor[0]![0]);
  const pts = [
    Math.min(...here.map((a) => a[1])),
    Math.min(...here.map((a) => a[2])),
    Math.max(...here.map((a) => a[3])),
    Math.max(...here.map((a) => a[4])),
  ];
  return { tool: "under", c, w: 0, pts, anchor };
}

/** The note is gone: what stays of it on the page. */
export const lineLeft = (s: Stroke) => (s.anchor && s.paper ? lineOf(s.anchor, s.paper) : null);

/** Start just below the selected words, or above them near the foot of the page. */
export function postIt(anchor: Anchor, ink: Rgb, paper: Rgb, aspect: number): TypedNote {
  const w = +SIZE.paper.toFixed(5);
  const width = widthFor(POST_IT, w, PAD * w);
  const height = (INITIAL_LINES * LEAD + 2 * PAD) * w * aspect;
  const room = wholePage(aspect);
  const [, left, , right] = anchor[0];
  const x = (left + right - width) / 2;
  const below = Math.max(...anchor.map((a) => a[4])) + 0.012 * aspect;
  const above = Math.min(...anchor.map((a) => a[2])) - 0.012 * aspect - height;
  const y = below + height <= room.y1 || above < room.y0 ? below : above;
  return settled(
    { tool: "type", t: "", w, c: ink, paper, anchor, pts: [x, y, x + width, y + height] },
    room,
    aspect,
  );
}

/** Move the loose corner. Keep all the words, even if a narrower sheet needs more lines. */
export function resizePostIt(s: TypedNote, right: number, bottom: number, aspect: number) {
  if (!s.paper) return s;
  const [x, y] = s.pts;
  const room = wholePage(aspect);
  const min = Math.min(s.pts[2], x + widthFor(NARROWEST, s.w, padOf(s)));
  const pts = [x, y, clamp(right, min, room.x1), clamp(bottom, y, room.y1)].map(round4);
  const resized = { ...s, pts };
  if (heightOf(resized, aspect) > room.y1 - y + 0.0001) return s;
  return settled(resized, room, aspect);
}

/** One thin band under each line, or beside vertical text. */
export function underlines(s: Stroke, offset = 0): Box[] {
  const bands: Box[] = [];
  for (const [page, x0, y0, x1, y1, down] of s.anchor ?? []) {
    if (page !== offset) continue;
    if (down) bands.push({ x0: x1 - (x1 - x0) * 0.13, x1, y0, y1 });
    else bands.push({ x0, x1, y0: y1 - (y1 - y0) * 0.13, y1 });
  }
  return bands;
}

/** The note with these words, or with as many of them as `room` takes. */
export function withWords(original: TypedNote, text: string, room: Box, aspect: number) {
  const s = original.paper
    ? original
    : {
        ...original,
        pts: [round4(room.x0), original.pts[1], round4(room.x1), original.pts[3]],
      };
  const all = lettersOf(text);
  const fits = (n: number) => {
    const t = all.slice(0, n).join("");
    return (
      t.length <= LONGEST &&
      (!s.paper || s.pts[2] - s.pts[0] >= 2 * padOf(s) + 2 * ADVANCE * s.w) &&
      heightOf({ ...s, t }, aspect) <= room.y1 - room.y0 + 0.0001
    );
  };
  let n = all.length;
  if (!fits(n)) {
    let low = 0;
    while (low < n - 1) {
      const mid = (low + n) >> 1;
      if (fits(mid)) low = mid;
      else n = mid;
    }
    n = low;
  }
  if (!n && !fits(0)) return { note: original, full: true };
  const note = settled(edited(s, all.slice(0, n).join("")), room, aspect);
  return { note, full: n < all.length };
}

/** What you see of it: its box, or the tab that a folded one is. */
export function boxOf(s: Stroke, aspect: number): Box {
  const [x0, y0, x1, y1] = s.pts as [number, number, number, number];
  return s.fold ? { x0, y0, x1: x0 + TAB.w, y1: y0 + TAB.h * aspect } : { x0, y0, x1, y1 };
}

/** Is (u, v) on it, or closer to it than `near` (in widths of the page)? */
export function isOn(s: Stroke, u: number, v: number, aspect: number, near = 0) {
  const b = boxOf(s, aspect);
  const dx = Math.max(b.x0 - u, u - b.x1, 0);
  const dy = Math.max(b.y0 - v, v - b.y1, 0) / aspect;
  return Math.hypot(dx, dy) <= near;
}

/** The post-its among a page's strokes, the topmost last: their paper covers the print. */
export const papersOf = (strokes: Stroke[], aspect: number) =>
  strokes
    .filter((s) => isTyped(s) && s.paper)
    .slice(-MOST)
    .map((s) => boxOf(s, aspect));
