// Type as it comes off a press. A font keeps every letter once, as a clean outline without ink; on paper the ink is
// squeezed out past the edge of the letter: thin strokes gain most, corners come out round, tight gaps close up. And no
// two letters are the same: each is a piece of metal of its own, a hair higher or lower, taking more ink or less.
//
// Done while a page is drawn (pdf.js draws letter by letter, with fillText), so it is as sharp as the page's picture and
// touches nothing but type: no scan, no photograph, no drawing.

import type { PDFDocumentProxy } from "pdfjs-dist";

// How many castings there are of a letter. (Few, and the same for all: the browser keeps each letter it has drawn at a
// width, and only looks it up the next time; with a width for every single one, a page takes three times as long.)
const CASTS = 6;

/** Settles what follows for one letter: four numbers about −1 … 1, always the same for the same letter of a page. */
function chance(n: number) {
  let h = Math.imul(n ^ 0x5bd1e995, 0x9e3779b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  const a = h & 255;
  const b = (h >>> 8) & 255;
  const c = (h >>> 16) & 255;
  const d = h >>> 24;
  return [
    (2 * Math.floor((a * CASTS) / 256)) / (CASTS - 1) - 1,
    b / 127.5 - 1,
    c / 127.5 - 1,
    d / 127.5 - 1,
  ];
}

/** How type comes off the press on a paper (paper.ts): spread, how far the ink goes past a letter's edge (cm); uneven, how much letters differ (0 … 1). */
export type Press = { key?: string; spread: number; uneven: number; perCm: number };
/** A page being printed: which one, and how many letters there were so far. */
type Job = Press & { page: number; count: number };
/** What pdf.js draws on: a canvas of its own. Let go of, it has none. */
type Sheet = { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D };

/** Dark enough to be ink on paper (light letters on a dark ground would lose, not gain). */
function isInk(style: CanvasRenderingContext2D["fillStyle"], seen: Map<string, boolean>) {
  if (typeof style !== "string") return false; // (a pattern)
  let v = seen.get(style);
  if (v === undefined) {
    const m = /^#(..)(..)(..)$/.exec(style);
    v =
      !!m && 0.3 * parseInt(m[1], 16) + 0.59 * parseInt(m[2], 16) + 0.11 * parseInt(m[3], 16) < 150;
    seen.set(style, v);
  }
  return v;
}

/**
 * From here on, letters drawn on this canvas are printed. job: { spread: how far the ink goes past a letter's edge (cm),
 * uneven: how much letters differ (0 … 1), perCm: the picture's pixels to a centimetre, page: whose letters differ in its
 * own way, count: letters so far }.
 */
function ink(ctx: CanvasRenderingContext2D, job: Job) {
  const seen = new Map<string, boolean>();
  const plain = ctx.fillText;
  ctx.fillText = function (text: string, x: number, y: number) {
    if (ctx.globalAlpha < 1 || !isInk(ctx.fillStyle, seen)) return plain.call(ctx, text, x, y);
    const n = chance(job.page * 100003 + job.count++);
    const m = ctx.getTransform();
    const k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)); // the picture's pixels to one of the letter's units
    if (!(k > 0)) return plain.call(ctx, text, x, y);
    const cm = job.perCm / k;
    const u = job.uneven;
    const wide = job.spread * (1 + 0.45 * u * n[0]) * cm;
    const X = x + 0.0008 * u * n[1] * cm;
    const Y = y + 0.0016 * u * n[2] * cm;
    plain.call(ctx, text, X, Y);
    const { lineWidth, lineJoin, strokeStyle } = ctx;
    ctx.lineWidth = 2 * wide;
    ctx.lineJoin = "round";
    ctx.strokeStyle = ctx.fillStyle;
    // (a little more to one side than to the other: type never stands quite level)
    ctx.strokeText(text, X + 0.5 * u * n[3] * wide, Y + 0.5 * u * n[0] * n[1] * wide);
    ctx.lineWidth = lineWidth;
    ctx.lineJoin = lineJoin;
    ctx.strokeStyle = strokeStyle;
  };
}

/** The canvases pdf.js makes for itself while it draws (a page with see-through parts is put together from several). */
export class Sheets {
  job: Job | null;

  constructor() {
    this.job = null;
  }
  create(width: number, height: number): Sheet {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    if (this.job) ink(context, this.job);
    return { canvas, context };
  }
  reset(it: Sheet, width: number, height: number) {
    it.canvas.width = width;
    it.canvas.height = height;
  }
  destroy(it: { canvas: HTMLCanvasElement | null; context: CanvasRenderingContext2D | null }) {
    it.canvas!.width = it.canvas!.height = 0; // (it comes from `create`, and only once)
    it.canvas = it.context = null;
  }
}

/** Draws a page (draw: () => a promise) with its type printed on `ctx`; how many letters there were. */
export async function printing(
  doc: PDFDocumentProxy,
  ctx: CanvasRenderingContext2D,
  press: Press,
  page: number,
  draw: () => Promise<unknown>,
) {
  const job = { ...press, page, count: 0 };
  ink(ctx, job);
  if (doc.canvasFactory instanceof Sheets) doc.canvasFactory.job = job;
  try {
    await draw();
  } finally {
    delete (ctx as Partial<CanvasRenderingContext2D>).fillText; // (`ink` put it on this one canvas: the browser's own is back)
    if (doc.canvasFactory instanceof Sheets) doc.canvasFactory.job = null;
  }
  return job.count;
}
