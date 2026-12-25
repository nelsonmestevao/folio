// A typed note goes on a blank part of the page or on a post-it. It is kept
// with the page's strokes (lib/strokes.ts), so it is saved and joined with them:
//   { tool: "type", t (its words), w (the letters' size, as a part of the page's width), c (the ink),
//     pts: [x0, y0, x1, y1] (its box), paper (a post-it's colour), anchor (its lines), fold (folded away) }
//
// Both faces break lines at the same letters so the words fit the same box on screen and in the PDF.

import type { WordBox } from "./text.ts";
import type { Rgb, Stroke } from "./types.ts";

export type TypedNote = Stroke & { tool: "type"; t: string };
/** Corners of a box: shares of the page. */
export type Box = { x0: number; y0: number; x1: number; y1: number };
type Ctx = CanvasRenderingContext2D;

export const isTyped = (s: Stroke): s is TypedNote => s.tool === "type";

/** The letters' size, of a page 6 inches wide: 7 points in a margin, 9 on a post-it */
export const SIZE = { margin: 7 / 432, paper: 9 / 432 };
export const HAND = '"Caveat", "Folio Typewriter", monospace';
export const TYPEWRITER = '"Folio Typewriter", "Courier New", monospace';
/** How many post-its a page takes: as many as its shader knows of (bookmats.ts) */
export const MOST = 12;
/** The most letters of one note. Its box is full long before. */
export const LONGEST = 2000;

const ADVANCE = 0.5995; // em: how wide each letter is
const LEAD = 1.28; // em: from line to line
const SPREAD = 0.045; // em: the ribbon's ink runs a little, or letters this small would look grey
const PAD = 0.9; // em: a post-it's margin
const POST_IT = 21; // letters in a line of a post-it
const INITIAL_LINES = 4;
const NARROWEST = 6; // letters on a post-it
const EDGE = 0.014; // this far from the edge of the page
const TAB = { w: 0.062, h: 0.034 }; // a folded post-it, in widths of the page

const round4 = (x: number) => Math.round(x * 10000) / 10000;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

// ------------------------------------------------------------------ the lines
const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u;
const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const cells = (letter: string) => (WIDE.test(letter) ? 2 : 1);

/** Keep the offsets used by the text field, including spaces lost at a line break. */
export function rowsOf(text: string, cols: number) {
  const out: { text: string; start: number }[] = [];
  let start = 0;
  for (const paragraph of text.split("\n")) {
    let line = "";
    let n = 0;
    const finish = () => {
      out.push({ text: line, start });
      start += line.length;
      line = "";
      n = 0;
    };
    for (const word of paragraph.match(/\s+|\S+/gu) ?? []) {
      const all = [...letters.segment(word)].map((x) => x.segment);
      const wide = all.reduce((sum, x) => sum + cells(x), 0);
      if (n + wide <= cols) {
        line += word;
        n += wide;
        continue;
      }
      if (n && !word.trim()) {
        finish();
        start += word.length;
        continue;
      }
      if (n && wide <= cols) finish();
      for (const x of all) {
        if (n && n + cells(x) > cols) finish();
        line += x;
        n += cells(x);
      }
    }
    // A space that wrapped just before a manual break already ended the line.
    if (line || !paragraph || start === text.length) finish();
    start++;
  }
  return out;
}

/** The words in lines of at most `cols` letters. A word that is longer is broken. */
export function linesOf(text: string, cols: number): string[] {
  return rowsOf(text, cols).map((row) => row.text.trimEnd());
}

const STYLES = ["bold", "italic", "under"] as const;
export type NoteStyle = (typeof STYLES)[number];
export type Emphasis = Pick<Stroke, NoteStyle>;

/** No selection means the whole note, including words typed later. */
export function hasStyle(mask: true | string | undefined, start: number, end: number) {
  return (
    mask === true ||
    (start < end &&
      typeof mask === "string" &&
      mask.length >= end &&
      !mask.slice(start, end).includes("0"))
  );
}

export function toggleStyle(s: TypedNote, style: NoteStyle, start: number, end: number): TypedNote {
  const { [style]: current, ...plain } = s;
  if (start === end) return current === true ? plain : { ...s, [style]: true };
  const mask = current === true ? "1".repeat(s.t.length) : (current ?? "").padEnd(s.t.length, "0");
  const mark = hasStyle(current, start, end) ? "0" : "1";
  const next = mask.slice(0, start) + mark.repeat(end - start) + mask.slice(end);
  return next.includes("1") ? { ...s, [style]: next } : plain;
}

/** Keep a selection's styles as words are inserted or removed. */
function edited(s: TypedNote, t: string): TypedNote {
  const note = { ...s, t };
  if (t === s.t || !STYLES.some((key) => typeof s[key] === "string")) return note;
  let start = 0,
    oldEnd = s.t.length,
    end = t.length;
  while (start < oldEnd && start < end && s.t[start] === t[start]) start++;
  while (oldEnd > start && end > start && s.t[oldEnd - 1] === t[end - 1]) {
    oldEnd--;
    end--;
  }
  for (const key of STYLES) {
    const mask = s[key];
    if (typeof mask !== "string") continue;
    const mark = mask[start] === "1" && (oldEnd > start || mask[start - 1] === "1") ? "1" : "0";
    const next = mask.slice(0, start) + mark.repeat(end - start) + mask.slice(oldEnd);
    if (next.includes("1")) note[key] = next;
    else delete note[key];
  }
  return note;
}

/** The editor, page and PDF all split words where their styles change. */
export function runsOf(s: Emphasis, text: string, offset = 0) {
  const at = (i: number) => ({
    bold: s.bold === true || s.bold?.[offset + i] === "1",
    italic: s.italic === true || s.italic?.[offset + i] === "1",
    under: s.under === true || s.under?.[offset + i] === "1",
  });
  const runs = [];
  let from = 0,
    style = at(0);
  if (STYLES.some((key) => typeof s[key] === "string")) {
    for (const { index } of letters.segment(text)) {
      const next = at(index);
      if (next.bold === style.bold && next.italic === style.italic && next.under === style.under)
        continue;
      runs.push({ ...style, text: text.slice(from, index) });
      from = index;
      style = next;
    }
  }
  runs.push({ ...style, text: text.slice(from) });
  return runs;
}

const padOf = (s: Stroke) => (s.paper ? PAD * s.w : 0);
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
const widthFor = (cols: number, w: number, pad: number) => (cols + 0.5) * ADVANCE * w + 2 * pad;

/** On the page, grow up to the longest line the writer asked for. */
export function lineWidth(text: string, w: number) {
  let longest = 0,
    used = 0;
  for (const { segment } of letters.segment(plain(text))) {
    if (segment === "\n") used = 0;
    else used += cells(segment);
    longest = Math.max(longest, used);
  }
  return Math.max(4 * w, widthFor(longest, w, 0));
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

/** What can be typed: no signs that nobody sees, and only so many. */
const plain = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "  ")
    // eslint-disable-next-line no-control-regex -- these are the ones that go
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\ufeff]/g, "");

/** The note with these words, or with as many of them as `room` takes. */
export function withWords(original: TypedNote, text: string, room: Box, aspect: number) {
  const s = original.paper
    ? original
    : {
        ...original,
        pts: [round4(room.x0), original.pts[1], round4(room.x1), original.pts[3]],
      };
  const all = [...letters.segment(plain(text))].map((x) => x.segment);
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

// ------------------------------------------------------------------ drawing
const RIGHT_TO_LEFT = /^[^\p{L}]*[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/u;

/** Draw it into a page of W × H pixels. */
export function drawTyped(ctx: Ctx, s: Stroke, W: number, H: number, selection?: [number, number]) {
  const aspect = W / H;
  const b = boxOf(s, aspect);
  const size = s.w * W;
  const pad = padOf(s) * W;
  const [x, y, w, h] = [b.x0 * W, b.y0 * H, (b.x1 - b.x0) * W, (b.y1 - b.y0) * H];
  ctx.save();
  if (s.paper) {
    ctx.fillStyle = `rgb(${s.paper.join(",")})`;
    ctx.fillRect(x, y, w, h);
    if (!s.fold) {
      // A sliver of the underside shows where the loose corner lifts.
      const curl = Math.min(size * 1.1, w / 6, h / 5);
      const shade = ctx.createLinearGradient(x + w - curl, y + h - curl, x + w, y + h);
      shade.addColorStop(0, "rgba(0,0,0,0)");
      shade.addColorStop(0.48, "rgba(0,0,0,0.12)");
      shade.addColorStop(0.51, "rgba(255,255,255,0.7)");
      shade.addColorStop(1, "rgba(255,255,255,0.12)");
      ctx.fillStyle = shade;
      ctx.fillRect(x + w - curl, y + h - curl, curl, curl);
    }
    // (the strip that sticks lies flat, and the rest a little off the page)
    ctx.fillStyle = "rgba(0,0,0,0.045)";
    ctx.fillRect(x, y, w, Math.min(h, s.fold ? 0.3 * h : 1.1 * size));
  }
  ctx.fillStyle = `rgb(${(s.c ?? [24, 23, 22]).join(",")})`;
  if (s.fold) {
    // (there is something on it)
    ctx.globalAlpha = 0.5;
    for (const [i, share] of [0.62, 0.4].entries())
      ctx.fillRect(x + 0.18 * w, y + (0.47 + 0.23 * i) * h, share * w, Math.max(1, 0.07 * h));
    ctx.restore();
    return;
  }
  ctx.globalAlpha = 0.96;
  const face = s.hand ? `${size * 1.18}px ${HAND}` : `${size}px ${TYPEWRITER}`;
  ctx.textBaseline = "alphabetic";
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineWidth = (s.hand ? 0.022 : SPREAD) * size;
  ctx.lineJoin = "round";
  const cols = colsOf(s);
  const wide = (cols + 0.5) * ADVANCE * size;
  const rows = rowsOf(s.t ?? "", cols);
  rows.forEach(({ text, start }, i) => {
    const line = selection ? text : text.trimEnd();
    const back = RIGHT_TO_LEFT.test(line);
    ctx.direction = back ? "rtl" : "ltr";
    ctx.textAlign = back ? "right" : "left";
    const [left, base] = [back ? x + w - pad : x + pad, y + pad + (i * LEAD + 0.94) * size];
    if (!line && !selection) return;
    const runs = runsOf(s, line, start).map((run) => {
      const font = (run.italic ? "italic " : "") + (run.bold ? "bold " : "") + face;
      ctx.font = font;
      return { ...run, font, width: ctx.measureText(run.text).width };
    });
    const total = runs.reduce((width, run) => width + run.width, 0);
    ctx.save();
    ctx.translate(left, base);
    ctx.scale(total > wide ? wide / total : 1, 1);
    // Use the very same lettering for the caret and selection, including handwriting.
    if (selection) {
      const [from, to] = selection;
      const next = rows[i + 1]?.start ?? Infinity;
      const distance = (offset: number) => {
        let n = offset - start;
        let width = 0;
        for (const run of runs) {
          if (n <= 0) break;
          ctx.font = run.font;
          width += n >= run.text.length ? run.width : ctx.measureText(run.text.slice(0, n)).width;
          n -= run.text.length;
        }
        return back ? -width : width;
      };
      if (from === to && from >= start && from < next) {
        const caret = Math.max(2, 0.1 * size);
        ctx.fillRect(distance(from) - caret / 2, -size * 0.88, caret, size * 1.1);
      } else if (from !== to && to > start && from < next) {
        const a = distance(from);
        ctx.save();
        ctx.globalAlpha = 0.24;
        ctx.fillRect(a, -size * 0.94, distance(to) - a, size * LEAD);
        ctx.restore();
      }
    }
    let at = 0;
    for (const run of runs) {
      ctx.font = run.font;
      ctx.fillText(run.text, at, 0);
      ctx.strokeText(run.text, at, 0);
      const advance = back ? -run.width : run.width;
      if (run.under) ctx.fillRect(at, size * 0.17, advance, size * 0.065);
      at += advance;
    }
    ctx.restore();
  });
  ctx.restore();
}

/** Only the note, on a canvas of its own, as it is on a page W pixels wide. A folded one lies open. */
export function pictureOf(s: Stroke, W: number, aspect: number) {
  const open: Stroke = { ...s, fold: false };
  const b = boxOf(open, aspect);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round((b.x1 - b.x0) * W));
  canvas.height = Math.max(1, Math.round(((b.y1 - b.y0) * W) / aspect));
  const ctx = canvas.getContext("2d")!;
  ctx.translate(-b.x0 * W, (-b.y0 * W) / aspect);
  drawTyped(ctx, open, W, W / aspect);
  return canvas;
}
