// The words on the open pages: what a search finds is marked on the paper and gone to, a word you hold is picked up (drag
// for more; copy it, look for it, highlight it), and a highlighter set down on a line of text runs along the lines, as
// far as you draw it. Mixed into Reader (reader.ts); the words come from text.ts.

import type { PDFDocumentProxy } from "pdfjs-dist";
import * as THREE from "three";

import { LV, NR } from "./airleaf.ts";
import { clamp } from "./anim.ts";
import { NARC, STATIONS } from "./block.ts";
import { isGreek } from "./dict/greek.ts";
import type { PageHit } from "./gestures.ts";
import { inkSettings, makeStroke, TOOL_KIND } from "./ink.ts";
import type { Drawer, Find, NewStroke, Tool } from "./ink.ts";
import { firstInside } from "./leaves.ts";
import type { Follow, Gesture, Picked, Picking, Pointer, ReaderPart } from "./reader-part.ts";
import * as store from "./store.ts";
import {
  BookText,
  boxes,
  letterAt,
  Numbers,
  pdfNames,
  plain,
  printedNumbers,
  wordAt,
} from "./text.ts";
import type { Hit, PageWords, TextLine, WordBox } from "./text.ts";
import { anchorOf, type Box, isLine, type Line, lineOf } from "./typed.ts";
import type { Stroke } from "./types.ts";

const HOLD = 420; // ms: held this long on a word, a finger picks it up
const STILL = 9; // px it may wander meanwhile
const GRIP = 34; // px round an end of what is picked up, where it can be taken hold of
const NIB = 0.951; // how high a chisel tip stands, held as it is (ink.ts: NIB_ANGLE)
const NUMS = 1; // the way page numbers are read (text.printedNumbers): a book done by another is done again

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/** How high a highlighter's stroke stands on a line, of the page's height. */
export const markHigh = (line: TextLine) => Math.min(1.24 * line.h, 0.985 * line.pitch);

/** A highlighter's stroke along part of a line, drawn as a careful hand draws it: nearly straight, not quite. */
export function alongLine(t: PageWords, box: WordBox, tool: Drawer): Stroke {
  const s = makeStroke(tool);
  const { line } = box;
  if (line.down) return downLine(t, box, s);
  const size = clamp(inkSettings.get(tool).size, 0.4, 1.25);
  const high = markHigh(line) * size;
  s.w = high / t.place / (s.tip === "chisel" ? NIB : 1);
  const mid = line.base - 0.29 * line.h;
  const n = clamp(Math.round((box.x1 - box.x0) / 0.055), 2, 14);
  const seed = line.a * 1.7 + line.base * 40;
  const lean = 0.05 * Math.sin(seed * 2.3);
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    s.pts.push(
      +(box.x0 + (box.x1 - box.x0) * k).toFixed(4),
      +(mid + line.h * (lean * (k - 0.5) + 0.022 * Math.sin(seed + i * 1.9))).toFixed(5),
    );
    s.wf.push(+(1 + 0.02 * Math.sin(seed * 1.3 + i * 2.6)).toFixed(3));
  }
  s.t = plain(t.str.slice(box.a, box.b));
  return s;
}

/** … and down a column of Chinese, the broad edge held across it. */
function downLine(t: PageWords, { line, a, b, x0, x1, y0, y1 }: WordBox, s: NewStroke): Stroke {
  const size = clamp(inkSettings.get(s.tool).size, 0.4, 1.25);
  const across = s.tip !== "round";
  if (across) s.tip = "across";
  s.w = (markHigh(line) * size) / t.place / (across ? NIB : 1);
  const mid = (x0 + x1) / 2;
  const n = clamp(Math.round((y1 - y0) / 0.055), 2, 14);
  const seed = line.a * 1.7 + mid * 40;
  for (let i = 0; i <= n; i++) {
    s.pts.push(
      +(mid + (line.h / t.place) * 0.03 * Math.sin(seed + i * 1.9)).toFixed(5),
      +(y0 + ((y1 - y0) * i) / n).toFixed(4),
    );
    s.wf.push(+(1 + 0.02 * Math.sin(seed * 1.3 + i * 2.6)).toFixed(3));
  }
  s.t = plain(t.str.slice(a, b));
  return s;
}

/** The words a highlighter's stroke lies on (one drawn free, or before strokes kept their words), or a line. */
export function wordsUnder(t: PageWords, s: Stroke): string {
  if (s.t) return s.t;
  if (isLine(s))
    return plain(
      s.anchor
        .filter(([offset]) => !offset)
        .map(([, l, top, r, b, down]) => {
          const pts = down
            ? [(l + r) / 2, top, (l + r) / 2, b]
            : [l, (top + b) / 2, r, (top + b) / 2];
          return wordsUnder(t, { tool: "yellow", w: 0, pts });
        })
        .join("\n"),
    );
  let x0 = 1;
  let x1 = 0;
  let y0 = 1;
  let y1 = 0;
  for (let i = 0; i < s.pts.length; i += 2) {
    x0 = Math.min(x0, s.pts[i]);
    x1 = Math.max(x1, s.pts[i]);
    y0 = Math.min(y0, s.pts[i + 1]);
    y1 = Math.max(y1, s.pts[i + 1]);
  }
  const out: string[] = [];
  for (const l of t.lines) {
    const mid = l.down ? (l.x0 + l.x1) / 2 : l.base - 0.25 * l.h;
    const near = (0.45 * l.h) / (l.down ? t.place : 1);
    if (l.down ? mid < x0 - near || mid > x1 + near : mid < y0 - near || mid > y1 + near) continue;
    let a = -1;
    let b = -1;
    for (let i = l.a; i < l.b; i++) {
      const c = l.down ? (t.ys![i] + t.ye![i]) / 2 : (t.xs[i] + t.xe[i]) / 2;
      if (l.down ? c < y0 || c > y1 : c < x0 || c > x1) continue;
      if (a < 0) a = i;
      b = i + 1;
    }
    if (a >= 0) out.push(t.str.slice(a, b));
  }
  return plain(out.join("\n"));
}

// (its data and the other parts' methods: `Reader` joins them all. Only the methods here are, so nothing is a field)
/* oxlint-disable typescript/no-unsafe-declaration-merging, typescript/no-empty-object-type */
export interface Words extends ReaderPart {}
export class Words {
  /** A highlighter running along the lines (`declare`: only methods are joined to the reader) */
  declare follow: Follow | null;
  /** How often the finds have been marked */
  declare markings?: number;

  // =============================================================== the book's text
  openText() {
    this.text = new BookText(this.meta, this.d.Wp / this.d.Hp);
    this.nums = new Numbers(this.meta);
    this.search = null; // { q, hits, at }
    this.picked = null; // { page, t, a, b }
    this.lined = null;
    this.follow = null;
    this.text.onRead(() => this.textRead());
  }

  /** The PDF is there: its words are read in the background. */
  readText(doc: PDFDocumentProxy) {
    this.text!.start(doc);
    this.readyWords();
    this.sayPages();
  }

  /** More of it has been read. */
  textRead() {
    if (this.search) this.lookFor(this.search.q, true);
    if (this.text!.ready && !(this.meta.nums && this.meta.nums.v === NUMS)) this.readNumbers();
    this.app.ui.onText();
  }

  /** What the pages are called: the PDF may say it, or the numbers printed on them do. */
  async readNumbers() {
    const { visit, meta, text } = this;
    const labels = await pdfNames(this.doc!);
    if (this.visit !== visit) return;
    const runs = labels ? null : printedNumbers(text!.pages!);
    meta.nums = { v: NUMS, ...(labels ? { labels } : runs && runs.length ? { runs } : {}) };
    store.putBook(meta).catch(() => {});
    this.syncFlags();
    this.updateBar();
  }

  /** What the page is called: the number printed on it, where that is known. */
  pageName(n: number) {
    return this.nums ? this.nums.name(n) : String(n);
  }

  /** `v` is printed on page n (null: forget what was said about it): the pages after it count on from there. */
  numberPage(n: number, v: number | null) {
    this.nums!.set(n, v);
    store.putBook(this.meta).catch(() => {});
    this.syncFlags();
    this.updateBar();
  }

  closeText() {
    clearTimeout(this.holdT);
    this.dropPicked();
    if (this.text) this.text.close();
    this.search = this.follow = null;
  }

  // =============================================================== where they are on the screen
  /** A spot of a page (u, v) as the screen shows it: [x, y], or null while its leaf isn't lying there. */
  pagePx(page: number, u: number, v: number): [number, number] | null {
    const leaf = this.leafOf.get(this.leafWith(page));
    if (!leaf || !leaf.resting) return null;
    const x = clamp(this.sideWith(page) ? u : 1 - u, 0, 1);
    const y = clamp(1 - v, 0, 1);
    let i = 0;
    while (i < NARC - 1 && STATIONS[i + 1] < x) i++;
    let j = 0;
    while (j < NR - 2 && LV[j + 1] < y) j++;
    const fx = (x - STATIONS[i]) / (STATIONS[i + 1] - STATIONS[i]);
    const fy = (y - LV[j]) / (LV[j + 1] - LV[j]);
    const { P } = leaf;
    const at = (jj: number, ii: number, out: THREE.Vector3) =>
      out.fromArray(P, 3 * (jj * (NARC + 1) + ii));
    _a.set(0, 0, 0);
    for (const [jj, ii, w] of [
      [j, i, (1 - fx) * (1 - fy)],
      [j, i + 1, fx * (1 - fy)],
      [j + 1, i, (1 - fx) * fy],
      [j + 1, i + 1, fx * fy],
    ])
      _a.addScaledVector(at(jj, ii, _b), w);
    leaf.mesh.updateWorldMatrix(true, false);
    this.app.camera.updateMatrixWorld(); // (as the next frame will show it, not the last one)
    _a.applyMatrix4(leaf.mesh.matrixWorld).project(this.app.camera);
    return [((_a.x + 1) / 2) * this.app.width, ((1 - _a.y) / 2) * this.app.height];
  }

  /** The spot of `page` under the pointer, also beside the page or while its leaf is coming down: [u, v]. */
  spotOn(page: number, x: number, y: number): [number, number] | null {
    const hit = this.hitPage(x, y);
    if (hit && hit.page === page) return [hit.u, hit.v];
    const bp = this.bookPoint(x, y);
    if (!bp) return null;
    return [this.sideWith(page) ? bp.x / this.d.Wp : 1 + bp.x / this.d.Wp, 0.5 - bp.y / this.d.Hp];
  }

  // =============================================================== looking for words
  /** Look for `q` in the book. How many there are; they're marked on the pages you see. */
  lookFor(q: string, again: boolean | null = false) {
    const text = this.text!; // (a book is open)
    text.hurry();
    const was =
      again && this.search && this.search.at >= 0 ? this.search.hits[this.search.at] : null;
    const hits = text.find(q).filter((h) => h.n >= firstInside(this.d.from));
    if (this.meta.rtl) hits.sort((a, b) => b.n - a.n || a.a - b.a);
    let at = -1;
    if (was) at = hits.findIndex((h) => h.n === was.n && h.a === was.a);
    this.search = { q, hits, at };
    this.markFinds();
    return hits.length;
  }

  endSearch() {
    if (!this.search) return;
    this.search = null;
    this.markFinds();
    this.app.ui.syncFinder();
  }

  /** The first find on the pages you're at, or after them (back at the start, if there is none). */
  findHere() {
    const { hits } = this.search!; // (only asked during a search)
    const page = this.pageHere();
    const i = hits.findIndex((h) => (this.meta.rtl ? h.n <= page + 1 : h.n >= page));
    return i < 0 ? 0 : i;
  }

  /** Go to find i; it's marked more strongly than the others. */
  goToFind(i: number) {
    const f = this.search;
    if (!f || !f.hits.length || !this.canTurn()) return;
    f.at = ((i % f.hits.length) + f.hits.length) % f.hits.length;
    const { n } = f.hits[f.at];
    for (const x of [n, this.sideWith(n) ? n - 1 : n + 1])
      this.text!.words(x, () => this.markFinds()); // (before the pages' pictures are asked for: those take longer)
    this.goToPage(n);
    this.markFinds();
    this.app.ui.syncFinder();
    if (this.zoomed) this.showFind();
  }

  nextFind(by: number) {
    const f = this.search;
    if (!f || !f.hits.length) return;
    this.goToFind(f.at < 0 ? this.findHere() : f.at + by);
  }

  /** The words round a find, and what stands beside it in the list. */
  around(hit: Hit) {
    return this.text!.around(hit);
  }
  placeOf(hit: Hit) {
    return this.pageName(hit.n);
  }
  /** How much of it has been looked through (0 … 1); empty: a scan has no words. */
  get read() {
    const { ready, done, empty } = this.text!;
    return { ready, done: done / this.meta.pages, empty };
  }

  /** Zoomed in: the find comes to the middle. */
  showFind() {
    const f = this.search;
    const hit = f && f.hits[f.at];
    if (!hit) return;
    const see = (t: PageWords) => {
      const box = boxes(t, hit.a, hit.b)[0];
      if (box && this.search === f && f.hits[f.at] === hit)
        this.lookAt(hit.n, (box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2);
    };
    const t = this.text!.words(hit.n, see);
    if (t) see(t);
  }

  /** The words of the open pages are got ready: a mouse picks them up at once. What follows the lines wants the next too. */
  readyWords() {
    if (!this.text) return;
    // (with no tool in hand, TOOL_KIND[null] is undefined: no marker; the same in followFrom)
    // (the typewriter looks for the margins)
    const reads =
      this.tool === "type" ||
      this.tool === "select" ||
      this.tool === "under" ||
      TOOL_KIND[this.tool as Tool] === "marker";
    const more = this.search || this.zoomed || reads ? 1 : 0;
    if (!more && this.phase === "opening") return; // (their pictures come first: `opened` asks again)
    const l = 2 * this.s + this.d.from - 1;
    for (let n = l - more; n <= l + 1 + more; n++) this.text.words(n);
  }

  /**
   * The finds on the pages about, on their paper. A page whose words aren't at hand yet is asked for once, and when it comes
   * all is marked again; only the latest marking waits for it, or each page would start as many as there were before it.
   */
  markFinds() {
    if (!this.ink) return;
    const out = new Map<number, Find[]>();
    const f = this.search;
    const marking = (this.markings = (this.markings || 0) + 1);
    if (f) {
      const s = this.fan ? this.fan.s1 : this.s;
      const lo = 2 * s + this.d.from - 4;
      const hi = lo + 7;
      const words = new Map<number, PageWords | null>();
      f.hits.forEach((h, i) => {
        if (h.n < lo || h.n > hi) return;
        if (!words.has(h.n)) {
          const come = () => marking === this.markings && this.markFinds();
          words.set(h.n, this.text!.words(h.n, come));
        }
        const t = words.get(h.n);
        if (!t) return;
        if (!out.has(h.n)) out.set(h.n, []);
        for (const b of boxes(t, h.a, h.b))
          out.get(h.n)!.push({ x0: b.x0, x1: b.x1, y0: b.y0, y1: b.y1, on: i === f.at });
      });
    }
    this.ink.setFinds(out);
    this.app.invalidate();
  }

  // =============================================================== picking words up
  /** The word at a spot of a page, or no further from it than `slack` (in heights of its line): null on blank paper. */
  wordUnder(hit: PageHit | null, slack = 0.3) {
    const t = hit && this.text ? this.text.words(hit.page) : null;
    const at = hit && letterAt(t, hit.u, hit.v, slack);
    const word = at && wordAt(t!, at.i);
    return word ? { page: hit.page, t: t!, word } : null; // (a letter was found: there are words)
  }

  /** The pointer moves on from the word it went down on: from here on it picks up all it passes. */
  startPicking(g: Gesture, hit: PageHit | null) {
    const at = this.wordUnder(hit);
    if (!at) return false;
    clearTimeout(this.holdT);
    this.app.clearPeek();
    Object.assign(g, { mode: "pick", word: at.word });
    this.pick(at.page, at.t, ...at.word);
    return true;
  }

  /** A finger (or the mouse) went down on a page: held still on a word, it picks that up. */
  armHold(hit: PageHit | null, p: Pointer) {
    clearTimeout(this.holdT);
    if (!hit || this.tool || this.fan || !this.text) return;
    this.text.words(hit.page); // (have its words ready by then)
    this.holdT = setTimeout(() => {
      if (
        !this.active ||
        this.phase !== "reading" ||
        this.pointers.size !== 1 ||
        !this.pointers.has(p.id) ||
        Math.hypot(p.x - p.x0, p.y - p.y0) > STILL
      )
        return;
      const at = this.wordUnder(hit, 0.5);
      if (!at) return;
      if (this.gesture && this.gesture.mode === "turn") this.releaseDrag(true); // (the edge it had lifted lies down)
      const now = at.t.str.slice(...at.word);
      this.gesture = { mode: "pick", word: at.word, held: p.type !== "mouse", now };
      this.pick(at.page, at.t, ...at.word);
      if (p.type !== "mouse") this.app.ui.showCovered(now, p.x, p.y);
    }, HOLD);
  }

  /**
   * A tap while words are being selected: the first word, and then the last. `first`: what is picked up already and waits
   * for the last. False: the tap was for something else.
   */
  tapWord(hit: PageHit | null, first: Picked | null, quiet = false) {
    const selects = this.tool === "select";
    if (selects && hit && (first || !quiet) && this.noteUnder(hit)?.paper) {
      this.dropPicked();
      return this.openAt(hit);
    }
    const at = this.wordUnder(hit, 0.5);
    if (first && at?.page === first.page) {
      this.pick(at.page, at.t, Math.min(first.a, at.word[0]), Math.max(first.b, at.word[1]));
      this.offerPicked();
      return true;
    }
    this.dropPicked();
    if (!selects) return !!first;
    if (!hit || !this.text || (quiet && !first)) return true;
    if (at) {
      this.pick(at.page, at.t, ...at.word);
      if (this.picked) this.picked.waits = "tap";
      this.offerPicked();
      return true;
    }
    const { text } = this;
    const late = () => {
      if (this.text === text && this.tool === "select" && !this.picked && !this.pointers.size)
        this.tapWord(hit, null);
    };
    const t = text.words(hit.page, late);
    if (t && !t.lines.length)
      this.app.ui.toast("This page is a picture. It has no words to select.");
    return true;
  }

  /** The first word is all that is wanted. */
  keepWord() {
    if (this.picked) delete this.picked.waits;
    this.offerPicked();
  }

  /** With the keyboard, start at a search result or the first word on the page. */
  selectWords() {
    if (this.phase !== "reading" || this.flights.length || !this.text) return;
    const found = this.search?.hits[this.search.at];
    const hit = found && Object.values(this.spreadPages()).includes(found.n) ? found : null;
    const page = hit?.n ?? this.pageHere();
    const text = this.text;
    const start = (t: PageWords) => {
      if (this.text !== text || (this.tool && this.tool !== "select")) return;
      if (!Object.values(this.spreadPages()).includes(page)) return;
      if (hit) {
        this.pick(page, t, hit.a, hit.b);
        this.offerPicked();
      } else this.stepWord(page, t, 1, false);
    };
    const t = text.words(page, start);
    if (t) start(t);
  }

  /** Left and right move one word. Shift holds the first word in place. */
  stepWord(page: number, t: PageWords, dir: number, extend: boolean) {
    const p = this.picked;
    const fixed = extend && p ? (p.fixed ?? [p.a, p.b]) : undefined;
    const back = p && fixed && p.a < fixed[0];
    const edge = p && (back ? wordAt(t, p.a) : wordAt(t, p.b - 1));
    const from = !p ? 0 : dir > 0 ? (edge?.[1] ?? p.b) : (edge?.[0] ?? p.a) - 1;
    for (let i = from; i >= 0 && i < t.str.length; i += dir) {
      const w = wordAt(t, i);
      if (!w || (dir > 0 && w[0] < from)) continue;
      this.pick(page, t, Math.min(w[0], fixed?.[0] ?? w[0]), Math.max(w[1], fixed?.[1] ?? w[1]));
      if (this.picked && fixed) this.picked.fixed = fixed;
      this.offerPicked();
      return;
    }
    if (!p) this.app.ui.toast("There are no words to select here.");
  }

  pick(page: number, t: PageWords, a: number, b: number) {
    this.picked = { page, t, a, b } as Picked; // (showPicked adds the wash)
    this.showPicked();
    if (this.aside) this.app.lexicon.foresee(this.pickedWord());
  }

  showPicked() {
    const { page, t, a, b } = this.picked!;
    const wash = boxes(t, a, b);
    if (!wash.length) return this.dropPicked();
    const last = wash[wash.length - 1];
    this.picked!.wash = wash;
    this.ink.setOver({
      page,
      wash,
      ends: last.line.down
        ? [
            { y: wash[0].y0, x0: wash[0].x0, x1: wash[0].x1 },
            { y: last.y1, x0: last.x0, x1: last.x1 },
          ]
        : [
            { x: wash[0].x0, y0: wash[0].y0, y1: wash[0].y1 },
            { x: last.x1, y0: last.y0, y1: last.y1 },
          ],
    });
    this.app.ui.hidePicked();
    this.app.invalidate();
  }

  /** The finger moves on: as far as the word under it. */
  dragPicked(g: Picking, x: number, y: number) {
    const P = this.picked;
    const at = P && this.spotOn(P.page, x, y - (g.lift || 0));
    const l = at && letterAt(P.t, at[0], at[1], Infinity, g.line);
    if (!l) return;
    g.line = l.line;
    const w = wordAt(P.t, l.i) || [l.i, l.i + 1];
    g.now = P.t.str.slice(...w);
    const a = Math.min(g.word[0], w[0]);
    const b = Math.max(g.word[1], w[1]);
    if (a === P.a && b === P.b) return;
    delete P.fixed;
    P.a = a;
    P.b = b;
    this.showPicked();
  }

  /** On one of the ends of what is picked up? Then it can be drawn out or in from there. */
  gripPicked(x: number, y: number) {
    const P = this.picked;
    if (!P) return null;
    const { wash } = P;
    const last = wash[wash.length - 1];
    let best = null as Picking | null;
    let far = GRIP;
    const { down } = last.line;
    [
      [down ? wash[0].x1 : wash[0].x0, wash[0].y0],
      [down ? last.x0 : last.x1, last.y1],
    ].forEach(([u, v], k) => {
      const q = this.pagePx(P.page, u, v);
      const d = q ? Math.hypot(q[0] - x, q[1] - y) : Infinity;
      if (d >= far) return;
      far = d;
      // (the other end stays: its word, and the line's height that the finger is above or below the text it moves)
      const mid = this.pagePx(
        P.page,
        u,
        k ? (last.y0 + last.y1) / 2 : (wash[0].y0 + wash[0].y1) / 2,
      );
      const stay = k ? wordAt(P.t, P.a) || [P.a, P.a + 1] : wordAt(P.t, P.b - 1) || [P.b - 1, P.b];
      best = { mode: "pick", word: stay, lift: down ? y - q![1] : y - mid![1] };
    });
    return best;
  }

  /** Let go: what can be done with it is shown beside it. */
  offerPicked() {
    if (!this.picked) return;
    if (this.aside && this.pickedWord()) void this.app.ui.dictionaries.lookAgain();
    else this.app.ui.showPicked();
  }

  /** What is picked up as the screen shows it: { l, r, t, b }, or null. */
  pickedBox() {
    const P = this.picked;
    return P && this.boxRound(P.wash.map((w) => [P.page, w] as const));
  }

  /** On the screen, round boxes of a page. null: one of them can't be seen. */
  boxRound(boxes: (readonly [page: number, box: Box])[]) {
    const out = { l: Infinity, r: -Infinity, t: Infinity, b: -Infinity };
    for (const [page, w] of boxes)
      for (const [u, v] of [
        [w.x0, w.y0],
        [w.x1, w.y0],
        [w.x0, w.y1],
        [w.x1, w.y1],
      ]) {
        const q = this.pagePx(page, u, v);
        if (!q) return null;
        out.l = Math.min(out.l, q[0]);
        out.r = Math.max(out.r, q[0]);
        out.t = Math.min(out.t, q[1]);
        out.b = Math.max(out.b, q[1]);
      }
    return boxes.length ? out : null;
  }

  pickedText() {
    const P = this.picked;
    return P ? plain(P.t.str.slice(P.a, P.b)) : "";
  }

  /** The first word of it to look up, put together where a line parts it. */
  pickedWord() {
    const P = this.picked;
    if (!P) return "";
    const { str } = P.t;
    const before = /\S+[-\u00ad\u2010]\s*\n\s*$/.exec(str.slice(Math.max(0, P.a - 80), P.a));
    const after = /^\S*[-\u00ad\u2010]\s*\n\s*\S+/.exec(str.slice(P.a));
    const all = (before ? before[0] : "") + (after ? after[0] : str.slice(P.a, P.b));
    const words = plain(all.replace(/[-\u00ad\u2010]\s*\n\s*/g, "")).split(/\s+/);
    return words.find(isGreek) ?? words.find((w) => /\p{L}/u.test(w)) ?? "";
  }
  /** … and the lines around it: they tell what language that is. */
  pickedAround() {
    const P = this.picked;
    return P ? P.t.str.slice(Math.max(0, P.a - 700), P.b + 700) : "";
  }

  /** Highlight what is picked up. */
  markPicked(tool: Drawer) {
    const P = this.picked;
    if (!P || !this.mayWrite("Sign in to write in books")) return;
    this.ink.addStrokes(
      P.page,
      boxes(P.t, P.a, P.b).map((b) => alongLine(P.t, b, tool)),
    );
    this.dropPicked();
    this.updateBar();
  }

  dropPicked() {
    this.dropLine();
    if (!this.picked) return;
    this.picked = null;
    if (this.ink) this.ink.setOver(null);
    this.app.ui.hidePicked();
    this.app.invalidate();
  }

  // =============================================================== a highlighter along the lines
  /** Set down on a line of text, it follows the text; anywhere else it draws as you move. */
  followFrom(hit: PageHit) {
    if (
      this.tool !== "under" &&
      (TOOL_KIND[this.tool as Tool] !== "marker" ||
        inkSettings.get(this.tool as Tool).lines === false)
    )
      return false;
    const t = this.text && this.text.words(hit.page);
    const at = letterAt(t, hit.u, hit.v, 0.3);
    if (!at) return false;
    this.follow = {
      page: hit.page,
      t: t!,
      i: at.i,
      word: wordAt(t!, at.i) || [at.i, at.i + 1],
      line: at.line,
      x: hit.u,
      y: hit.v,
    } as Follow; // (a letter was found, so there are words; followTo adds the strokes)
    this.followTo(hit.u, hit.v);
    return true;
  }

  followTo(u: number, v: number) {
    const F = this.follow!;
    const at = letterAt(F.t, u, v, Infinity, F.line);
    if (!at) return;
    F.line = at.line;
    let [a, b] = F.word;
    if (at.i < a || at.i >= b) {
      const w = wordAt(F.t, at.i) || [at.i, at.i + 1];
      a = Math.min(a, w[0]);
      b = Math.max(b, w[1]);
    } else {
      // within one word: that word, unless it's plainly only a part of it that you draw over
      const from = Math.min(F.i, at.i);
      const to = Math.max(F.i, at.i) + 1;
      const part =
        (F.line.down ? Math.abs(v - F.y) : Math.abs(u - F.x) * F.t.place) > 0.5 * F.line.h &&
        to - from >= 2 &&
        (to - from) / (b - a) < 0.6;
      if (part) [a, b] = [from, to];
    }
    const on = boxes(F.t, a, b);
    if (this.tool === "under") {
      const anchor = anchorOf(on);
      F.strokes = anchor.length ? [lineOf(anchor, inkSettings.underColor().rgb)] : [];
    } else F.strokes = on.map((x) => alongLine(F.t, x, this.tool as Drawer)); // (a marker: followFrom)
    this.ink.setOver({ page: F.page, strokes: F.strokes });
    this.app.invalidate();
  }

  /** Lifted: the strokes stay. */
  followEnd(keep = true) {
    const F = this.follow;
    this.follow = null;
    this.ink.setOver(null);
    if (!F || !keep) return;
    this.ink.addStrokes(F.page, F.strokes);
    const [line] = F.strokes;
    if (line && isLine(line)) this.showLine(F.page, line);
  }

  // =============================================================== a line under words
  /** Underline what is picked up. The line stands on its own until it gets a note. */
  underlinePicked() {
    const P = this.picked;
    if (!P || !this.mayWrite("Sign in to write in books")) return;
    const anchor = anchorOf(P.wash);
    if (!anchor.length) return;
    const line = lineOf(anchor, inkSettings.underColor().rgb);
    this.ink.addStrokes(P.page, [line]);
    this.showLine(P.page, line);
    this.updateBar();
  }

  /** What can be done with it stands beside it, and waits for a tap. */
  showLine(page: number, line: Line) {
    this.dropPicked();
    this.lined = { page, line };
    this.app.ui.showLine();
  }

  dropLine() {
    if (!this.lined) return false;
    this.lined = null;
    this.app.ui.hideLine();
    return true;
  }

  linedBox() {
    const { page, line } = this.lined ?? {};
    if (!page || !line) return null;
    const on = line.anchor.map(
      ([offset, x0, y0, x1, y1]) => [page + offset, { x0, y0, x1, y1 }] as const,
    );
    return this.boxRound(on.filter(([n]) => this.pagePx(n, 0.5, 0.5)));
  }

  /** Each frame: the bar goes along with its line, and goes with it (erased here, or on another device). */
  followLine() {
    if (!this.lined) return;
    const { page, line } = this.lined;
    if (!this.ink.marks.get(page)?.includes(line)) this.dropLine();
    else this.app.ui.placeLine();
  }

  /** A post-it for the line, in its colour. */
  postLine() {
    if (this.lined) this.newPost(this.lined.page, this.lined.line, this.lined.line.anchor);
  }

  /** The next lines get this colour too. */
  dyeLine(id: string) {
    if (!this.lined) return;
    const { page, line } = this.lined;
    inkSettings.set("under", "color", id);
    const dyed = { ...line, c: inkSettings.underColor().rgb };
    this.ink.swap(page, line, dyed);
    this.showLine(page, dyed);
    this.updateBar();
    this.app.invalidate();
  }

  removeLine() {
    if (!this.lined) return;
    const { page, line } = this.lined;
    this.dropLine();
    this.ink.swap(page, line, null);
    this.offerUndo("Line removed");
  }
}
