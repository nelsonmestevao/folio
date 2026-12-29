// The dictionary's reader (lexicon.ts): an open book like yours. It comes from beyond the screen, its print is as sharp, and
// what is beside the point in a dictionary (notes, your place, wear) it leaves alone.

import type { PDFDocumentProxy } from "pdfjs-dist";
import * as THREE from "three";

import { clamp } from "./anim.ts";
import type { DictHit } from "./dict/search.ts";
import { Volume } from "./dict/volume.ts";
import type { Find } from "./ink.ts";
import type { Desk } from "./lexicon-desk.ts";
import type { DictEntry, Lexicon } from "./lexicon.ts";
import type { PageCanvas } from "./pdfdoc.ts";
import { DEG } from "./reader-common.ts";
import type { Pose, Timer } from "./reader-part.ts";
import { Reader } from "./reader.ts";
import { boxes } from "./text.ts";
import type { Hit } from "./text.ts";

const COMES = 0.85; // s: it opens
const QUICK = 1.7; // it shuts so much faster than a book from the shelf
const FROM = { right: [1, 0], left: [-1, 0], below: [0, -1], above: [0, 1] } as const;

const _at = new THREE.Vector3();
const _turn = new THREE.Quaternion();
const _size = new THREE.Vector3();
const _desk = new THREE.Vector3();
const _tilt = new THREE.Quaternion();
const _v = new THREE.Vector3();

export class LexiconReader extends Reader {
  declare app: Desk;
  readonly lexicon: Lexicon;
  /** How far it has come (0 … 1) */
  came = 0;
  private later?: Timer;

  constructor(desk: Desk, lexicon: Lexicon) {
    super(desk);
    this.lexicon = lexicon;
    // (a search goes through all the volumes, and outlasts the one that lies there: it is the lexicon's)
    Object.defineProperty(this, "search", { get: () => lexicon.search, set() {} });
  }

  get volume() {
    return this.entry as DictEntry;
  }

  /** Shut, beyond the screen on the side it comes from. */
  shelfPose(out: Pose) {
    this.readPose(out, this.zoomTarget);
    const { app, d } = this;
    const [x, y] = FROM[this.lexicon.from];
    const per =
      (2 * Math.tan((app.camera.fov * DEG) / 2) * (app.cameraBase.z - out.pos.z)) /
      (app.height * this.zoomTarget);
    if (x)
      out.pos.x =
        app.cameraBase.x +
        this.panTarget.x +
        x * (0.5 * app.width * per + 0.53 * d.closedW * out.scale);
    if (y)
      out.pos.y =
        app.cameraBase.y +
        this.panTarget.y +
        y * (0.5 * app.height * per + 0.53 * d.Hc * out.scale);
    return out;
  }
  liftPose(out: Pose) {
    return this.shelfPose(out);
  }

  /** As close as it goes: four times what it opens at, as your book does. (That is a column, and may be close already.) */
  closest() {
    const { opens } = this.lexicon;
    return opens ? Math.max(super.closest(), 4 * opens) : 100;
  }

  /** It comes gliding and slows down, and its cover goes over meanwhile. (Reader.update has the way it goes.) */
  update(dt: number, time: number) {
    if (this.phase === "opening") {
      this.came = Math.min(1, this.came + dt / COMES);
      const left = Math.pow(1 - this.came, 2.6);
      const way = left > 0.5 ? Math.cbrt((1 - left) / 4) : 1 - Math.cbrt(2 * left) / 2;
      this.tl = 0.3 + 1.15 * way - dt;
    }
    return super.update(this.phase === "closing" ? dt * QUICK : dt, time);
  }

  /**
   * The lamps stand on the desk both books lie on. The dictionary is only seen from nearer than yours: so it lies there as
   * the larger book it looks. (As it lies when it opens at a word: moved by hand, it takes its light along, as yours does.)
   */
  placeLightFrame() {
    super.placeLightFrame();
    const { app, lexicon } = this;
    const big = lexicon.app;
    const R = big.reader;
    if (!R.isOpen || !lexicon.light?.in) return;
    const at = lexicon.lies ?? this;
    const z = at.zoomTarget;
    const { matrix } = this.lightFrame;
    matrix.decompose(_at, _turn, _size);
    const per =
      (2 * Math.tan((app.camera.fov * DEG) / 2) * (app.cameraBase.z - _at.z)) / (app.height * z);
    const own = R.worldPerPx(R.rest.z);
    // where its middle is on the screen, and that spot over your book's desk
    const { part, cameraBase } = app;
    const sx = part.x + part.w / 2 + (_at.x - cameraBase.x - at.panTarget.x) / per;
    const sy = part.y + part.h / 2 - (_at.y - cameraBase.y - at.panTarget.y) / per;
    _at.set(
      big.cameraBase.x + R.rest.x + (sx - big.width / 2) * own,
      big.cameraBase.y + R.rest.y - (sy - big.height / 2) * own,
      0,
    );
    _size.multiplyScalar(own / per);
    // the desk slopes; and its pages lie as high there as yours, or so thick a book would stand in its own light
    const its = R.lightFrame.matrix;
    its.decompose(_desk, _tilt, _v);
    const up = _v.set(0, 0, 1).applyQuaternion(_tilt);
    _at.z = _desk.z - ((_at.x - _desk.x) * up.x + (_at.y - _desk.y) * up.y) / up.z;
    _at.addScaledVector(up, 0.5 * (R.d.tp * its.getMaxScaleOnAxis() - this.d.tp * _size.x));
    matrix.compose(_at, _turn, _size);
  }

  setTable() {
    super.setTable();
    const u = this.model.mats.table.uniforms;
    if (!this.lexicon.alone) for (const v of u.dish.value) v.set(0, 0, 0, 0); // (the lamps stand by your book)
    u.strength.value = this.lexicon.k;
  }

  // =============================================================== open and close
  opened() {
    super.opened();
    this.lexicon.show();
  }
  close() {
    const { zoomTarget: z } = this;
    const { x, y } = this.panTarget;
    super.close();
    this.zoomTarget = z; // (it goes as it lies)
    this.panTarget.set(x, y);
  }
  finishClose() {
    super.finishClose();
    clearTimeout(this.later);
    if (!this.lexicon.changing) this.lexicon.gone();
  }

  // its file stays open for the next word
  bringDoc() {
    return this.lexicon.docOf(this.volume);
  }
  letDocsGo() {}
  async moreHands() {}

  openText() {
    super.openText();
    // (what a search counts and what is marked have to be the same letters: volume.ts)
    if (this.lexicon.alone) this.text!.doc = this.volume.words ??= new Volume(this.volume.blob);
  }
  readText(doc: PDFDocumentProxy) {
    this.text!.doc ??= doc; // (page by page, as it is wanted: not all of it)
  }
  /** Beside your book, the pages that are read out are your book's. */
  sayPages() {
    if (this.lexicon.alone) super.sayPages();
  }

  // =============================================================== a search
  lookFor(q: string, again: boolean | null = false) {
    const s = this.lexicon.search;
    if (!again || (s?.lacks && s.over)) this.lexicon.lookFor(q);
    this.markFinds();
    return this.lexicon.search?.hits.length ?? 0;
  }
  endSearch() {
    this.lexicon.endSearch();
  }
  findHere() {
    const { vol } = this.volume;
    const page = this.pageHere();
    const { hits } = this.lexicon.search!; // (only asked during a search)
    return Math.max(
      0,
      hits.findIndex((h) => h.vol > vol || (h.vol === vol && h.n >= page)),
    );
  }
  goToFind(i: number) {
    const f = this.lexicon.search;
    if (!f?.hits.length) return;
    f.at = ((i % f.hits.length) + f.hits.length) % f.hits.length;
    void this.lexicon.toFind(f.hits[f.at]);
    this.lexicon.app.ui.syncFinder();
  }
  around(hit: Hit) {
    return (hit as DictHit).round;
  }
  /** The word it stands under; in the preface and the like, its heading. */
  placeOf(hit: Hit) {
    const { k } = hit as DictHit;
    return typeof k === "number" ? this.lexicon.finder!.get(k).word : k;
  }
  get read() {
    const s = this.lexicon.search;
    return { ready: !s || s.over, done: s && !s.over ? s.done : 1, empty: false };
  }

  /** The finds on the pages about, and the word that was looked up. */
  markFinds() {
    if (!this.ink) return;
    const { own, search: f } = this.lexicon;
    const out = new Map<number, Find[]>(own ? [[own.n, own.boxes]] : []);
    const lo = 2 * (this.fan ? this.fan.s1 : this.s) + this.d.from - 4;
    const near = f
      ? f.hits.filter((h) => h.vol === this.volume.vol && h.n >= lo && h.n <= lo + 7)
      : [];
    const marking = (this.markings = (this.markings || 0) + 1);
    for (const n of new Set(near.map((h) => h.n))) {
      const t = this.text!.words(n, () => marking === this.markings && this.markFinds());
      if (!t) continue;
      const its = near
        .filter((h) => h.n === n)
        .flatMap((h) =>
          boxes(t, h.a, h.b).map(({ x0, x1, y0, y1 }) => {
            return { x0, x1, y0, y1, on: h === f!.hits[f!.at] };
          }),
        );
      out.set(n, [...(out.get(n) ?? []), ...its]);
    }
    this.ink.setFinds(out);
    this.app.invalidate();
  }

  // =============================================================== its pages
  // nothing about them has to be found out, or kept: they are typeset, and white
  async loadNotes() {}
  saveSpread() {
    this._saveT = 0;
  }
  noteTurn() {}
  readAhead() {}
  samplePage() {}
  async keepThumb() {}
  async listKept() {
    return new Map<number, number>();
  }

  /** The page with the word may be drawn already (Lexicon.warm). */
  renderPage(n: number, priority: number, height: number, ahead = false): Promise<PageCanvas> {
    const { early } = this.lexicon;
    const its = early && early.entry === this.entry && early.n === n;
    if (its && Math.abs(early.height / height - 1) < 0.08) {
      this.lexicon.early = null;
      return early.done.catch(() => super.renderPage(n, priority, height, ahead));
    }
    return super.renderPage(n, priority, height, ahead);
  }

  /** The page with the word first, at once as fine as it is looked at; what the next turn shows when that is there. */
  prefetchSpread(s: number, priority = 1) {
    const l = 2 * s + this.d.from - 1;
    const there = this.lexicon.page;
    if (there === l || there === l + 1) this.requestPage(there, 0, this.fine);
    for (const n of [l, l + 1]) this.requestPage(n, priority);
    clearTimeout(this.later);
    this.later = setTimeout(() => {
      if (!this.active || this.s !== s || this.phase !== "reading") return;
      for (const n of [l + 2, l - 1, l + 3, l - 2]) this.requestPage(n, priority + 3);
    }, 900);
    this.ageAhead();
  }
  /** How high its pages' pictures are, seen as near as it opens. */
  get fine() {
    const near = (this.zoomTarget / (this.alone || 1)) * 0.95;
    return Math.round(clamp(this.texH * Math.max(1, near), 0, this.texMax));
  }

  // =============================================================== words in it
  pick(...its: Parameters<Reader["pick"]>) {
    super.pick(...its);
    this.lexicon.foresee(this.pickedWord());
  }
  offerPicked() {
    if (!this.picked) return;
    const word = this.pickedWord();
    if (!/\s/.test(this.pickedText().trim()) && this.lexicon.leads(word))
      return void this.lexicon.follow(word);
    this.app.ui.showPicked();
  }
  pickedBox() {
    const b = super.pickedBox();
    const { x, y } = this.app.part;
    return b && { l: b.l + x, r: b.r + x, t: b.t + y, b: b.b + y };
  }
}
