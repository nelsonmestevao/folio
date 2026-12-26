// A book has been set anew (textbook.ts): its marks go along. What was highlighted along the lines lies on the same words
// again, wherever they are now; what was written by hand keeps its shape and stands beside the line it stood beside.

import type { PDFDocumentProxy } from "pdfjs-dist";

import { type Drawer, MARKER_COLORS, TOOL_KIND } from "./ink.ts";
import { fitNote } from "./note-space.ts";
import { boxes, type PageWords, readPage, type TextLine, type WordBox } from "./text.ts";
import {
  type Anchor,
  anchorOf,
  boxOf,
  isLine,
  isTyped,
  type Line,
  lineOf as lineUnder,
  settled,
  type TypedNote,
  wholePage,
} from "./typed.ts";
import type { Marks, PlaceMap, Rgb, Stroke } from "./types.ts";
import { alongLine, markHigh } from "./words.ts";

/** A line as the typesetter noted it (type/worker.ts, `mapOf`), in points: block, letter, left, right, base line. */
type MapLine = { b: number; l: number; x0: number; x1: number; y: number };
type Side = { x0: number; x1: number };
type PageLook = { n: number; W: number; H: number; lines: MapLine[]; cols: Side[]; t: PageWords };
/** A book set in one way. */
export type SetBook = { doc: PDFDocumentProxy; map: PlaceMap };
/** What a stroke along a line lies on: letters from … to of block b; high: of the line's type */
type Covered = { b: number; from: number; to: number; s: Stroke; high: number };
type StrokeBox = { s: Stroke; x0: number; x1: number; y0: number; y1: number; lit: boolean };
/** Strokes that belong together. color: of what is highlighted; null: it is written */
export type Note = {
  strokes: Stroke[];
  color: Rgb | null;
  y: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  last: StrokeBox;
  /** A typed note is always on its own */
  typed?: TypedNote;
  /** … and so is a line under words */
  line?: Line;
};

const LETTER = /[\p{L}\p{N}]/u;
const YELLOW = MARKER_COLORS[0].rgb as Rgb;
export const followsWords = (s: Stroke) =>
  (TOOL_KIND[s.tool] || "marker") === "marker" && s.t != null;

/** A page: its size, its words, and its lines as the typesetter noted them. */
async function look(cache: Map<number, PageLook>, { doc, map }: SetBook, n: number) {
  if (!cache.has(n)) {
    const vp = (await doc.getPage(n)).getViewport({ scale: 1 });
    const W = vp.width;
    const H = vp.height;
    const raw = map.lines[n - 1] || [];
    const lines: MapLine[] = [];
    for (let i = 0; i < raw.length; i += 5)
      lines.push({ b: raw[i], l: raw[i + 1], x0: raw[i + 2], x1: raw[i + 3], y: raw[i + 4] });
    cache.set(n, { n, W, H, lines, cols: colsOf(lines), t: await readPage(doc, n, W / H) });
    if (cache.size > 6) cache.delete(cache.keys().next().value!);
  }
  return cache.get(n)!;
}

/** The columns of a page that has several, each as wide as its lines: [{ x0, x1 }]. */
function colsOf(lines: MapLine[]) {
  const own = lines.filter((l) => l.b >= 0);
  const wide = own.map((l) => l.x1 - l.x0).sort((a, b) => a - b)[Math.floor(own.length * 0.7)] || 0;
  const cols: Side[] = [];
  for (const l of own.sort((a, b) => a.x0 - b.x0)) {
    if (l.x1 - l.x0 > 1.4 * wide) continue; // (a heading across them)
    const c = cols.find((q) => l.x0 < q.x1 - 6 && l.x1 > q.x0 + 6);
    if (c) {
      c.x0 = Math.min(c.x0, l.x0);
      c.x1 = Math.max(c.x1, l.x1);
    } else cols.push({ x0: l.x0, x1: l.x1 });
  }
  return cols;
}
const colOf = (p: PageLook, l: MapLine): Side =>
  p.cols.find((c) => l.x0 < c.x1 - 2 && l.x1 > c.x0 + 2) || { x0: l.x0, x1: l.x1 };

/** In a column of Chinese: the piece of it that begins above y (points), or null. */
function pieceAt(p: PageLook, L: TextLine, y: number) {
  const mid = ((L.x0 + L.x1) / 2) * p.W;
  let best: MapLine | null = null;
  for (const l of p.lines)
    if (
      Math.abs((l.x0 + l.x1) / 2 - mid) < 0.25 * L.h * p.H &&
      l.y <= y + 2 &&
      (!best || l.y > best.y)
    )
      best = l;
  return best;
}
const downTo = (p: PageLook, L: TextLine, y: number) => {
  let i = L.a;
  while (i < L.b && p.t.ys![i] * p.H < y - 2) i++;
  return i;
};

/** The typesetter's line a line of the page's words is, or null (a running head). */
function lineOf(p: PageLook, L: TextLine, x: number) {
  let best: MapLine | null = null;
  for (const l of p.lines)
    if (Math.abs(l.y - L.base * p.H) < 0.3 * L.h * p.H && x > l.x0 - 4 && x < l.x1 + 4) best = l;
  return best;
}
const letters = (t: PageWords, a: number, b: number) => {
  let n = 0;
  for (let i = a; i < b; i++) if (LETTER.test(t.str[i])) n++;
  return n;
};
const startIn = (p: PageLook, L: TextLine, l: MapLine) => {
  let i = L.a;
  while (i < L.b && p.t.xe[i] * p.W < l.x0 - 3) i++;
  return i;
};

/** What a stroke along a line lies on: { b, from, to (letters of the block), s, line }, or null. */
function wordsOf(p: PageLook, s: Stroke): Covered | null {
  let [x0, x1, y] = [1, 0, 0];
  for (let i = 0; i < s.pts.length; i += 2) {
    x0 = Math.min(x0, s.pts[i]);
    x1 = Math.max(x1, s.pts[i]);
    y += (2 * s.pts[i + 1]) / s.pts.length;
  }
  if (p.t.down) return wordsDown(p, s, x0, x1);
  let L: TextLine | null = null;
  let far = Infinity;
  for (const l of p.t.lines) {
    const d = Math.abs(l.base - 0.29 * l.h - y) + Math.max(0, l.x0 - x1, x0 - l.x1);
    if (d < far) [far, L] = [d, l];
  }
  if (!L || far > L.h) return null;
  const l = lineOf(p, L, ((x0 + x1) / 2) * p.W);
  if (!l) return null;
  let a = -1;
  let b = -1;
  for (let i = L.a; i < L.b; i++) {
    const c = (p.t.xs[i] + p.t.xe[i]) / 2;
    if (c < x0 || c > x1) continue;
    if (a < 0) a = i;
    b = i + 1;
  }
  if (a < 0) return null;
  const from = l.l + letters(p.t, startIn(p, L, l), a);
  return { b: l.b, from, to: from + letters(p.t, a, b), s, high: (s.w * p.t.place) / markHigh(L) };
}

/** … and one down a column. */
function wordsDown(p: PageLook, s: Stroke, x0: number, x1: number): Covered | null {
  const ys = s.pts.filter((_, i) => i % 2);
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const x = (x0 + x1) / 2;
  let L: TextLine | null = null;
  let far = Infinity;
  for (const l of p.t.lines) {
    if (!l.down) continue;
    const d = Math.abs((l.x0 + l.x1) / 2 - x) * p.t.place + Math.max(0, l.y0 - y1, y0 - l.y1);
    if (d < far) [far, L] = [d, l];
  }
  if (!L || far > L.h) return null;
  let a = -1;
  let b = -1;
  for (let i = L.a; i < L.b; i++) {
    const c = (p.t.ys![i] + p.t.ye![i]) / 2;
    if (c < y0 || c > y1) continue;
    if (a < 0) a = i;
    b = i + 1;
  }
  if (a < 0) return null;
  const at = pieceAt(p, L, p.t.ys![a] * p.H);
  const to = pieceAt(p, L, p.t.ys![b - 1] * p.H);
  if (!at || !to || to.b !== at.b) return null;
  return {
    b: at.b,
    from: at.l + letters(p.t, downTo(p, L, at.y), a),
    to: to.l + letters(p.t, downTo(p, L, to.y), b),
    s,
    high: (s.w * p.t.place) / markHigh(L),
  };
}

/**
 * marks: Map(page → strokes); before, after: { doc, map }. → { marks: Map }
 */
export async function moveMarks(
  marks: Marks,
  before: SetBook,
  after: SetBook,
): Promise<{ marks: Marks }> {
  const olds = new Map<number, PageLook>();
  const news = new Map<number, PageLook>();
  const out: Marks = new Map();
  const put = (n: number, list: Stroke[]) => out.set(n, [...(out.get(n) || []), ...list]);

  // every line of a block, in the order they are read
  const byBlock = new Map<number, (MapLine & { n: number })[]>();
  after.map.lines.forEach((raw, k) => {
    for (let i = 0; i < raw.length; i += 5) {
      if (!byBlock.has(raw[i])) byBlock.set(raw[i], []);
      byBlock.get(raw[i])!.push({
        n: k + 1,
        b: raw[i],
        l: raw[i + 1],
        x0: raw[i + 2],
        x1: raw[i + 3],
        y: raw[i + 4],
      });
    }
  });
  for (const ls of byBlock.values()) ls.sort((a, b) => a.l - b.l);
  /** The line letter `l` of block `b` is on now; a block that has no line of its own: the one before it. */
  const lineAt = (b: number, l: number) => {
    for (let k = b; k >= 0; k--) {
      const ls = byBlock.get(k);
      if (!ls) continue;
      let hit = ls[0];
      if (k < b) return ls[ls.length - 1];
      for (const x of ls) if (x.l <= l) hit = x;
      return hit;
    }
    return null;
  };

  // Highlighters and Post-its follow the same letters through a change of layout.
  const eachLine = async (w: Covered, visit: (q: PageLook, box: WordBox) => void) => {
    const ls = byBlock.get(w.b) || [];
    for (let k = 0; k < ls.length; k++) {
      const l = ls[k];
      const end = ls[k + 1] ? ls[k + 1].l : Infinity;
      if (end <= w.from || l.l >= w.to) continue;
      const q = await look(news, after, l.n);
      const L = q.t.lines.find((x) =>
        x.down
          ? Math.abs(((x.x0 + x.x1) / 2) * q.W - (l.x0 + l.x1) / 2) < 0.25 * x.h * q.H &&
            x.y0 * q.H < l.y + 0.7 * x.h * q.H &&
            x.y1 * q.H > l.y + 1
          : lineOf(q, x, (l.x0 + l.x1) / 2) &&
            Math.abs(x.base * q.H - l.y) < 1.5 &&
            x.x1 * q.W > l.x0 &&
            x.x0 * q.W < l.x1,
      );
      if (!L) continue;
      // count along to its first letter, and to its last
      let i = L.down ? downTo(q, L, l.y) : startIn(q, L, l);
      let at = l.l;
      let a = -1;
      let b = -1;
      for (; i < L.b && at < w.to && !(L.down && at >= end); i++) {
        if (!LETTER.test(q.t.str[i])) continue;
        if (at >= w.from) {
          if (a < 0) a = i;
          b = i + 1;
        }
        at++;
      }
      if (a < 0) continue;
      // (points and quotation marks that belong to it, but not the hyphen)
      while (b < L.b && /[.,;:!?”’»)\]·]/.test(q.t.str[b])) b++;
      for (const box of boxes(q.t, a, b)) visit(q, box);
    }
  };

  async function movePost(n: number, note: TypedNote | Line, anchor: Anchor) {
    const lines: Anchor = [];
    let first: PageLook | undefined;
    for (const [offset, x0, y0, x1, y1] of anchor) {
      if (n + offset > before.doc.numPages) continue;
      const p = await look(olds, before, n + offset);
      const w = wordsOf(p, { ...note, pts: [x0, y0, x1, y1] });
      if (!w) continue;
      await eachLine(w, (q, box) => {
        first ??= q;
        lines.push(...anchorOf([box], q.n - first.n));
      });
    }
    if (!first || !lines.length) return false;
    const { W, H, n: page } = first as PageLook;
    if (isLine(note)) {
      put(page, [lineUnder(lines, note.c)]);
      return true;
    }
    const dx = lines[0][1] - anchor[0][1],
      dy = lines[0][2] - anchor[0][2];
    const pts = note.pts.map((v, i) => v + (i % 2 ? dy : dx));
    put(page, [settled({ ...note, pts, anchor: lines }, wholePage(W / H), W / H)]);
    return true;
  }

  for (const [n, list] of [...marks].sort((a, b) => a[0] - b[0])) {
    if (!list.length) continue;
    const p = await look(olds, before, n);
    const free: Stroke[] = [];
    // along the lines: neighbouring strokes of one colour are one piece again
    const runs: Covered[] = [];
    for (const s of list) {
      if (isTyped(s) && s.anchor && (await movePost(n, s, s.anchor))) continue;
      if (isLine(s)) {
        // (its words were not found: it stays where it was)
        if (!(await movePost(n, s, s.anchor))) put(Math.min(after.map.lines.length, n), [s]);
        continue;
      }
      const w = followsWords(s) ? wordsOf(p, s) : null;
      if (!w) {
        free.push(s);
        continue;
      }
      const last = runs[runs.length - 1];
      if (
        last &&
        last.b === w.b &&
        w.from >= last.to - 1 &&
        w.from <= last.to + 1 &&
        last.s.tool === s.tool &&
        String(last.s.c) === String(s.c)
      )
        last.to = w.to;
      else runs.push(w);
    }
    for (const w of runs) {
      await eachLine(w, (q, box) => {
        const s = alongLine(q.t, box, w.s.tool as Drawer);
        const tip = w.s.tip === "round" ? "round" : box.line.down ? "across" : "chisel";
        put(q.n, [{ ...s, c: w.s.c, a: w.s.a, tip, w: (w.high * markHigh(box.line)) / q.t.place }]);
      });
    }
    if (!free.length) continue;
    // by hand: what belongs together moves together
    for (const g of notesOn(free, p.W / p.H)) {
      const mid = ((g.y0 + g.y1) / 2) * p.H;
      const cx = ((g.x0 + g.x1) / 2) * p.W;
      // the line it stands beside: of the nearest column, where a page has several
      const away = (l: MapLine) =>
        p.t.down
          ? Math.abs((l.x0 + l.x1) / 2 - cx) + Math.max(0, l.y - mid)
          : Math.abs(l.y - mid) + 3 * Math.max(0, colOf(p, l).x0 - cx, cx - colOf(p, l).x1);
      const near = p.lines.reduce<MapLine | null>(
        (b, l) => (l.b >= 0 && (!b || away(l) < away(b)) ? l : b),
        null,
      );
      const to = near && lineAt(near.b, near.l);
      const m = to ? to.n : Math.min(after.map.lines.length, n);
      const q = await look(news, after, m);
      let x = (cx / p.W) * q.W;
      let y = (mid / p.H) * q.H;
      if (near && to && q.t.down)
        x = (to.x0 + to.x1) / 2 + (p.t.down ? cx - (near.x0 + near.x1) / 2 : 0);
      else if (near && to) {
        y = to.y + (p.t.down ? 0 : mid - near.y);
        if (!p.t.down) {
          const [P, Q] = [colOf(p, near), colOf(q, to)];
          x =
            cx < P.x0
              ? Q.x0 + cx - P.x0
              : cx > P.x1
                ? Q.x1 + cx - P.x1
                : Q.x0 + ((cx - P.x0) / (P.x1 - P.x0 || 1)) * (Q.x1 - Q.x0);
        }
      }
      // (on the page, all of it)
      const hw = ((g.x1 - g.x0) / 2) * p.W;
      const hh = ((g.y1 - g.y0) / 2) * p.H;
      x = Math.max(hw + 3, Math.min(q.W - hw - 3, x));
      y = Math.max(hh + 3, Math.min(q.H - hh - 3, y));
      const moved = g.strokes.map((s) => ({
        ...s,
        w: (s.w * p.W) / q.W,
        pts: s.pts.map(
          (v, i) => +(i % 2 ? (y + v * p.H - mid) / q.H : (x + v * p.W - cx) / q.W).toFixed(5),
        ),
      }));
      const note = moved[0];
      if (isTyped(note) && !note.paper) {
        const aspect = q.W / q.H;
        const others = (out.get(m) ?? []).filter(isTyped).map((s) => boxOf(s, aspect));
        put(m, [fitNote([...q.t.lines, ...others], note, aspect) ?? note]);
      } else put(m, moved);
    }
  }
  return { marks: out };
}

// ------------------------------------------------------------------ a page's marks, sorted into notes
/**
 * What belongs together: a highlighter's strokes line after line, and what was written close by. → [{ strokes, y, color
 * (highlighted) or null (written), x0, x1, y0, y1 }], from the top of the page down.
 */
export function notesOn(strokes: Stroke[], aspect: number): Note[] {
  const all = strokes
    .filter((s) => s.pts && s.pts.length > 1)
    .map((s) => {
      const b: StrokeBox = {
        s,
        x0: 1,
        x1: 0,
        y0: 1,
        y1: 0,
        lit: (TOOL_KIND[s.tool] || "marker") === "marker",
      };
      for (let i = 0; i < s.pts.length; i += 2) {
        b.x0 = Math.min(b.x0, s.pts[i]);
        b.x1 = Math.max(b.x1, s.pts[i]);
        b.y0 = Math.min(b.y0, s.pts[i + 1]);
        b.y1 = Math.max(b.y1, s.pts[i + 1]);
      }
      const r = (s.w / 2) * aspect;
      b.y0 -= r;
      b.y1 += r;
      return b;
    })
    .sort((a, b) =>
      a.s.tip === "across" && b.s.tip === "across"
        ? b.x0 - a.x0 || a.y0 - b.y0
        : a.y0 - b.y0 || a.x0 - b.x0,
    );
  const out: Note[] = [];
  const like = (a: Rgb | null, b: Rgb | null) => a && b && a.join() === b.join();
  for (const b of all) {
    const color = b.lit ? b.s.c || YELLOW : null;
    const box = { color, y: b.y0, x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, last: b };
    if (isTyped(b.s)) {
      out.push({ strokes: [b.s], ...box, typed: b.s });
      continue;
    }
    if (isLine(b.s)) {
      out.push({ strokes: [b.s], ...box, color: b.s.c, line: b.s });
      continue;
    }
    const near = out.find((g) =>
      g.typed || g.line
        ? false
        : b.s.tip === "across" // (down a column of Chinese, and on in the next one)
          ? like(g.color, color) &&
            g.last.s.tip === "across" &&
            b.x1 < g.last.x1 &&
            g.last.x0 - b.x1 < 0.06 &&
            b.y0 < g.last.y0 + 0.02 &&
            g.last.y1 > b.y1
          : b.lit
            ? like(g.color, color) &&
              b.y0 - g.y1 < 0.45 * (b.y1 - b.y0) &&
              b.s.pts.length > 0 &&
              !(b.s.t != null && g.last.s.t != null && b.x0 > 0.45 && g.last.x1 < 0.6)
            : !g.color && b.y0 - g.y1 < 0.03 && b.x0 - g.x1 < 0.12 && g.x0 - b.x1 < 0.12,
    );
    if (!near) {
      out.push({ strokes: [b.s], ...box });
      continue;
    }
    near.strokes.push(b.s);
    near.last = b;
    near.x0 = Math.min(near.x0, b.x0);
    near.x1 = Math.max(near.x1, b.x1);
    near.y0 = Math.min(near.y0, b.y0);
    near.y1 = Math.max(near.y1, b.y1);
  }
  return out;
}
