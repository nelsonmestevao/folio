// Draw a note on a page or on its own for PDF export.
import { rowsOf, runsOf } from "./note-text.ts";
import { boxOf, colsOf, LEAD, padOf, widthFor } from "./typed.ts";
import type { Stroke } from "./types.ts";

type Ctx = CanvasRenderingContext2D;

const HAND = '"Caveat", "Folio Typewriter", monospace';
export const TYPEWRITER = '"Folio Typewriter", "Courier New", monospace';
const SPREAD = 0.045; // em: the ribbon's ink runs a little, or letters this small would look grey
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
  const wide = widthFor(cols, size, 0);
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
