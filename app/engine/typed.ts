// A typed note: words in typewriter letters, straight onto the margin or on a post-it that lies on the page. It is kept
// with the page's strokes (lib/strokes.ts), so it is saved and joined with them:
//   { tool: "type", t (its words), w (the letters' size, as a part of the page's width), c (the ink),
//     pts: [x0, y0, x1, y1] (its box), paper (a post-it's colour), fold (it is folded away) }
//
// Every letter of a typewriter is as wide as the next one, so where the lines break is counted, not measured: a note has
// the same lines on every screen and in the PDF.

import type { Rgb, Stroke } from "./types.ts";

export type TypedNote = Stroke & { tool: "type"; t: string };
/** Corners of a box: shares of the page. */
export type Box = { x0: number; y0: number; x1: number; y1: number };
type Ctx = CanvasRenderingContext2D;

export const isTyped = (s: Stroke): s is TypedNote => s.tool === "type";

/** The letters' size, of a page 6 inches wide: 7 points in a margin, 9 on a post-it */
export const SIZE = { margin: 7 / 432, paper: 9 / 432 };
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
const LEAST = 4; // lines: a post-it is never lower
const NARROWEST = 6; // letters: a margin with room for fewer takes no note
const EDGE = 0.014; // this far from the edge of the page
const GAP = 0.012; // … and from the print
const TAB = { w: 0.062, h: 0.034 }; // a folded post-it, in widths of the page

const round4 = (x: number) => Math.round(x * 10000) / 10000;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

// ------------------------------------------------------------------ the lines
const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u;
const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const cells = (letter: string) => (WIDE.test(letter) ? 2 : 1);

/** The words in lines of at most `cols` letters. A word that is longer is broken. */
export function linesOf(text: string, cols: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    let n = 0;
    for (const word of paragraph.match(/\s+|\S+/gu) ?? []) {
      const all = [...letters.segment(word)].map((x) => x.segment);
      const wide = all.reduce((sum, x) => sum + cells(x), 0);
      if (n + wide <= cols) {
        line += word;
        n += wide;
        continue;
      }
      // (the space at which a line breaks is not seen)
      const space = !word.trim();
      if (n && (space || wide <= cols)) {
        out.push(line.trimEnd());
        [line, n] = space ? ["", 0] : [word, wide];
        continue;
      }
      for (const x of all) {
        if (n && n + cells(x) > cols) {
          out.push(line.trimEnd());
          [line, n] = ["", 0];
        }
        line += x;
        n += cells(x);
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

const padOf = (s: Stroke) => (s.paper ? PAD * s.w : 0);
const colsOf = (s: Stroke) =>
  Math.max(1, Math.floor((s.pts[2]! - s.pts[0]! - 2 * padOf(s)) / (ADVANCE * s.w)));
/** (half a letter wider, so that rounding never takes one off) */
const widthFor = (cols: number, w: number, pad: number) => (cols + 0.5) * ADVANCE * w + 2 * pad;

/** How high its words make it, as a part of the page's height. `aspect`: the page's width over its height. */
function heightOf(s: TypedNote, aspect: number) {
  const n = linesOf(s.t, colsOf(s)).length;
  return ((s.paper ? Math.max(LEAST, n) : n) * LEAD * s.w + 2 * padOf(s)) * aspect;
}

// ------------------------------------------------------------------ where it stands
/** What of a page is print, as far as its words say. */
export type Print = { l: number; r: number; t: number; b: number };
/** (a scan without words) */
const USUAL: Print = { l: 0.12, r: 0.88, t: 0.08, b: 0.92 };

/** The margin around (u, v), or null where there is print or too little room to type. */
export function marginAt(print: Print | null, u: number, v: number, aspect: number): Box | null {
  const { l, r, t, b } = print ?? USUAL;
  const [low, high] = [EDGE * aspect, 1 - EDGE * aspect];
  const wide = (x0: number, x1: number) => x1 - x0 >= widthFor(NARROWEST, SIZE.margin, 0);
  if (u < l && wide(EDGE, l - GAP)) return { x0: EDGE, x1: l - GAP, y0: low, y1: high };
  if (u > r && wide(r + GAP, 1 - EDGE)) return { x0: r + GAP, x1: 1 - EDGE, y0: low, y1: high };
  if (u < l || u > r) return null;
  const line = LEAD * SIZE.margin * aspect;
  const gap = GAP * aspect;
  if (v < t && t - gap - low >= line) return { x0: l, x1: r, y0: low, y1: t - gap };
  if (v > b && high - b - gap >= line) return { x0: l, x1: r, y0: b + gap, y1: high };
  return null;
}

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

/** An empty note begun at (u, v): in the margin there, or else on a post-it of this colour. */
export function begun(
  { u, v, margin, ink, paper }: { u: number; v: number; margin: Box | null; ink: Rgb; paper: Rgb },
  aspect: number,
): TypedNote {
  const w = margin ? SIZE.margin : SIZE.paper;
  const pad = margin ? 0 : PAD * w;
  // (above and below the print it begins where you tap; beside it, it takes all the room there is)
  const across = margin && margin.x1 - margin.x0 > 0.4;
  const left = across
    ? clamp(u, margin.x0, margin.x1 - widthFor(NARROWEST, w, 0))
    : (margin?.x0 ?? 0);
  const cols = margin ? Math.floor((margin.x1 - left) / (ADVANCE * w) - 0.5) : POST_IT;
  const width = widthFor(cols, w, pad);
  const x = margin ? left : u - width / 2;
  const y = v - (margin ? 0.5 * LEAD * w : pad + LEAD * w) * aspect;
  const note: TypedNote = {
    tool: "type",
    t: "",
    w: +w.toFixed(5),
    c: ink,
    pts: [x, y, x + width, y],
  };
  if (!margin) note.paper = paper;
  return settled(note, margin ?? wholePage(aspect), aspect);
}

/** A note from the margin on a post-it of its own, in the same place. */
export function onPaper(s: TypedNote, paper: Rgb, aspect: number): TypedNote {
  const [x0, y0] = s.pts as [number, number];
  const w = +SIZE.paper.toFixed(5);
  const wide = widthFor(POST_IT, w, PAD * w);
  return settled({ ...s, w, paper, pts: [x0, y0, x0 + wide, y0] }, wholePage(aspect), aspect);
}

/** What can be typed: no signs that nobody sees, and only so many. */
const plain = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "  ")
    // eslint-disable-next-line no-control-regex -- these are the ones that go
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\ufeff]/g, "");

/** The note with these words, or with as many of them as `room` takes. */
export function withWords(s: TypedNote, text: string, room: Box, aspect: number) {
  const all = [...letters.segment(plain(text))].map((x) => x.segment);
  const fits = (n: number) => {
    const t = all.slice(0, n).join("");
    return t.length <= LONGEST && heightOf({ ...s, t }, aspect) <= room.y1 - room.y0 + 1e-6;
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
  const note = settled({ ...s, t: all.slice(0, n).join("") }, room, aspect);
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
export function drawTyped(ctx: Ctx, s: Stroke, W: number, H: number) {
  const aspect = W / H;
  const b = boxOf(s, aspect);
  const size = s.w * W;
  const pad = padOf(s) * W;
  const [x, y, w, h] = [b.x0 * W, b.y0 * H, (b.x1 - b.x0) * W, (b.y1 - b.y0) * H];
  ctx.save();
  if (s.paper) {
    ctx.fillStyle = `rgb(${s.paper.join(",")})`;
    ctx.fillRect(x, y, w, h);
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
  ctx.font = `${size}px ${TYPEWRITER}`;
  ctx.textBaseline = "alphabetic";
  ctx.strokeStyle = ctx.fillStyle;
  ctx.lineWidth = SPREAD * size;
  ctx.lineJoin = "round";
  const cols = colsOf(s);
  const wide = (cols + 0.5) * ADVANCE * size;
  linesOf(s.t ?? "", cols).forEach((line, i) => {
    const back = RIGHT_TO_LEFT.test(line);
    ctx.direction = back ? "rtl" : "ltr";
    ctx.textAlign = back ? "right" : "left";
    const [left, base] = [back ? x + w - pad : x + pad, y + pad + (i * LEAD + 0.94) * size];
    ctx.fillText(line, left, base, wide);
    ctx.strokeText(line, left, base, wide);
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
