// The dictionary beside your book. You look a word up, and the big book for its language slides in over the desk and falls
// open at it. Your book moves over to make room, just as far as the page you read stays in view, and lies on top: the
// dictionary comes in under it, from the side of the page's outer edge (held upright: at its head or its foot, whichever is
// nearer to the word).
//
// It is an open book like yours, with a reader of its own (lexicon-reader.ts) at a desk of its own (lexicon-desk.ts). Both
// are drawn one after the other, the dictionary first.
//
// With no book open it comes too: then the whole desk is its own, the lamps come over to it as they do to a book, and the
// shelf dissolves meanwhile ("alone"). Lying there alone it can be searched like any book, through all its volumes
// (dict/search.ts); a find in another volume opens that one.
//
// There are many (dict/library.ts): each a list of words and one volume or several, every volume a PDF. Another volume, or
// another dictionary, is another book: the one that lies there goes, and that one comes.

import type { PDFDocumentProxy } from "pdfjs-dist";
import * as THREE from "three";

import { clamp, easeInOutCubic } from "./anim.ts";
import { bookDims } from "./book3d.ts";
import { Finder } from "./dict/find.ts";
import type { Found, Place } from "./dict/find.ts";
import { isGreek } from "./dict/greek.ts";
import * as library from "./dict/library.ts";
import type { Step } from "./dict/library.ts";
import { Searcher } from "./dict/search.ts";
import type { DictHit, Search } from "./dict/search.ts";
import type { Dict } from "./dict/types.ts";
import { Volume } from "./dict/volume.ts";
import type { Find } from "./ink.ts";
import { fromOf, onRight } from "./leaves.ts";
import { deskOf, Light, Still } from "./lexicon-desk.ts";
import type { Desk } from "./lexicon-desk.ts";
import { LexiconReader } from "./lexicon-reader.ts";
import type { App } from "./main.ts";
import { OpenBook } from "./openbook.ts";
import { openPdf, renderPageToCanvas } from "./pdfdoc.ts";
import type { PageCanvas } from "./pdfdoc.ts";
import type { ScreenBox } from "./place.ts";
import type { Spot } from "./reader-part.ts";
import type { Entry } from "./shelf.ts";
import { boxes, readPage, wordAt } from "./text.ts";
import type { PageWords } from "./text.ts";
import type { BookMeta, Look } from "./types.ts";

const LETTER = 20; // px: as large as an em of its print needs to be on the screen
const AIR = 5; // mm left and right of the column you read
const DOWN = 0.2; // the word stands so far down its part of the screen
const SLIDE = 0.55; // s: your book moves over
const VOLUMES = 3; // so many stay open for the next word

const LOOK: Look = {
  cloth: "#1c2a44",
  ink: "#efebe2",
  accent: "#d9ab5f",
  spineStyle: "serif",
  type: 2,
  motif: "rings",
  coverMode: "cloth",
  material: "cloth",
};

/** A volume of a dictionary, as a book: what a shelf keeps of one, and its file. */
export type DictEntry = Entry & {
  blob: Blob;
  dict: Dict;
  vol: number;
  doc: Promise<PDFDocumentProxy> | null;
  /** Its words, for a search */
  words?: Volume;
};
/** Words of a dictionary to open it at. spot: no entry's place, but a find's */
type Asked = Found & { i?: number; spot?: Place };
type At = Asked & { i: number; dict: Dict; entry: DictEntry };

// ------------------------------------------------------------------ what has been chosen, in this browser
type Chosen = {
  /** Dictionaries, the last one first */
  last?: string[];
  /** Language → the one a word is looked up in */
  def?: Record<string, string>;
  /** Book → its language, where somebody had to say so */
  lang?: Record<string, string>;
  /** Where each was open last */
  at?: Record<string, number>;
};
const CHOSEN = "folio.dictionaries";
function chosen(): Chosen {
  try {
    return (JSON.parse(localStorage.getItem(CHOSEN) ?? "null") as Chosen | null) ?? {};
  } catch {
    return {};
  }
}
function keep(patch: Chosen) {
  try {
    localStorage.setItem(CHOSEN, JSON.stringify({ ...chosen(), ...patch }));
  } catch {
    // (no room: it is asked again)
  }
}

export class Lexicon {
  readonly app: App;
  /** Is it on the desk, or on its way? */
  on = false;
  /** … with no book of yours open */
  alone = false;
  leaving = false;
  /** One volume goes and another comes */
  changing = false;
  /** How far your book has moved over (0 … 1) */
  k = 0;
  from: "right" | "left" | "below" | "above" = "right";
  /** What it is open at, and the words you came by */
  at: At | null = null;
  private trail: At[] = [];
  /** The PDF's page with it */
  page = 0;
  /** What is looked for in all of it, lying there alone */
  search: Search | null = null;
  /** The mark over the word that was looked up */
  own: { n: number; boxes: Find[] } | null = null;
  /** The zoom it opens at */
  opens = 0;
  /** So it lies on the desk, for the lamps */
  lies: { zoomTarget: number; panTarget: THREE.Vector2 } | null = null;
  /** A page that is drawn before it is asked for */
  early: { n: number; height: number; entry: DictEntry; done: Promise<PageCanvas> } | null = null;

  // (`declare`: these come with the first word: `prepare`)
  declare light?: Light;
  declare desk: Desk;
  declare reader: LexiconReader;
  /** Its camera, but over the whole canvas */
  declare view: THREE.PerspectiveCamera;
  declare entry: DictEntry;
  private still = new Still();
  private searcher: Searcher | null = null;
  /** Dictionary → its words, unpacked; volume → the book it is */
  private finders = new Map<string, Finder>();
  private books = new Map<string, DictEntry>();
  /** How many of them stay */
  private room = 2;
  private t = 0;
  /** Each asking: an answer to an earlier one is dropped */
  private turn = 0;
  /** Its leaf hasn't come down yet: it is shown again then; and it is to be shown as soon as it can turn */
  private down = false;
  private late = false;
  /** How large a millimetre is, once you came closer by hand among the finds */
  private near = 0;
  private spotAt: { side: number; a: number; b: number } | null = null;
  /** How far your book goes (px), and has gone; and where you were on it */
  private shift = { x: 0, y: 0 };
  private slid = { x: 0, y: 0 };
  private was: Spot | null = null;
  /** The words about the one that was looked up, and whether another dictionary could be asked */
  around = "";
  private many = false;

  constructor(app: App) {
    this.app = app;
  }

  /** May a word be looked up at all? */
  knows(text: string) {
    return !!library.scriptOf(text);
  }

  // =============================================================== which dictionary
  get chosen() {
    return chosen().last ?? [];
  }
  /** One was chosen; `book`: somebody had to say which language that is in. */
  choose(dict: Dict, book = false) {
    const { reader } = this.app;
    const last = [dict.id, ...this.chosen.filter((id) => id !== dict.id)].slice(0, 12);
    keep({ last });
    if (book && reader.isOpen) keep({ lang: { ...chosen().lang, [reader.meta.id]: dict.code } });
  }
  /** Which of several for a language a word is looked up in. */
  defaultOf(code: string) {
    return chosen().def?.[code] ?? null;
  }
  setDefault(dict: Dict) {
    keep({ def: { ...chosen().def, [dict.code]: dict.id } });
  }

  /**
   * What there is for a word of your book. dict: the one to open; null: the server has none for it, or several for its
   * language, and nobody has said yet which. all: the likeliest first.
   */
  async suited(word: string, around: string) {
    const all = await library.suited(word, around, this.chosen);
    const { reader } = this.app;
    const mine = all.filter((q) => q.here);
    this.around = around;
    this.many = mine.length > 1;
    // its language: the one said for this book, if the word can be in it; else that of one here that suits nearly as well
    // as the best
    const told = all.some((q) => q.k > 0);
    const book = reader.isOpen ? chosen().lang?.[reader.meta.id] : undefined;
    let code: string | undefined;
    if (book && mine.some((q) => q.d.code === book && (q.k > 0.25 || !told))) code = book;
    else if (told) code = mine.find((q) => q.k >= 0.6)?.d.code;
    else if (new Set(mine.map((q) => q.d.code)).size === 1) code = mine[0].d.code;
    const its = mine.filter((q) => q.d.code === code).map((q) => q.d);
    const one = its.length === 1 ? its[0] : its.find((d) => d.id === this.defaultOf(d.code));
    return { dict: one ?? null, all };
  }

  // =============================================================== its files
  /** Its words. */
  async finderOf(dict: Dict, step?: Step) {
    const { finders } = this;
    let f = finders.get(dict.id);
    if (!f) {
      const words = await library.part(dict, "words", step);
      const open = words.stream().pipeThrough(new DecompressionStream("gzip"));
      f = new Finder(new Uint8Array(await new Response(open).arrayBuffer()), dict.code);
    }
    finders.delete(dict.id);
    finders.set(dict.id, f);
    this.thin();
    return f;
  }
  /** No more of them than there is room for; what lies there stays. */
  private thin() {
    for (const id of this.finders.keys()) {
      if (this.finders.size <= this.room) return;
      if (id !== this.at?.dict.id) this.finders.delete(id);
    }
  }

  /** One of its volumes, as a book. */
  private async bookOf(dict: Dict, vol: number, finder: Finder, step?: Step) {
    const { books } = this;
    const id = `${dict.id}/${vol + 1}`;
    let e = books.get(id);
    if (!e) {
      const blob = await library.part(dict, vol + 1, step);
      e = books.get(id) ?? this.bind(dict, vol, blob, finder);
    }
    books.delete(id);
    books.set(id, e);
    for (const [key, old] of books) {
      if (books.size <= VOLUMES) break;
      if (old === e || old === this.entry) continue;
      books.delete(key);
      this.unbind(old);
    }
    return e;
  }

  private bind(dict: Dict, vol: number, blob: Blob, { head }: Finder): DictEntry {
    const { pages } = head.vols[vol];
    const look: Look = { ...LOOK, ...dict.look, coverMode: "cloth" };
    // (no book of the shelf has such an id, so nothing about it is kept: store.ts)
    const meta: BookMeta = {
      id: `~dict/${dict.id}/${vol + 1}`,
      title: dict.title + (head.vols.length > 1 ? ` ${vol + 1}` : ""),
      author: dict.author ?? "",
      fileName: "",
      look,
      paper: { v: 2, type: "wove", gsm: 64 },
      aspect: head.W / head.H,
      inner: head.x[0],
      pages,
      size: blob.size,
      spread: 0,
      addedAt: 0,
      openedAt: 0,
      outline: [],
    };
    // (its paper against book wove's: a large one some 4 cm in all, as thick as the real ones are for their size)
    const d = bookDims(pages, meta.aspect, clamp(260 / pages, 0.15, 0.7), fromOf(meta));
    // (it stands on no shelf: only what binds it is there)
    const title = { meta, d, look, slot: new THREE.Group(), coverState: "none", marks: null };
    return {
      ...title,
      tex: null,
      mats: null,
      model: null,
      blob,
      dict,
      vol,
      doc: null,
    } as unknown as DictEntry;
  }

  /** A volume isn't wanted any more: its pages, and its binding. */
  private unbind(e: DictEntry) {
    const { doc } = e;
    e.doc = null;
    doc?.then((its) => its.destroy()).catch(() => {});
    if (e.model) this.light?.within(() => this.desk.shelf.disposeEntry(e));
    e.coverState = "none";
  }

  /** Its pages, opened. */
  docOf(e: DictEntry) {
    return (e.doc ??= e.blob
      .arrayBuffer()
      .then((bytes) => openPdf(bytes))
      .catch((error: unknown) => {
        e.doc = null;
        throw error;
      }));
  }

  /** Its desk and its reader, made once. */
  private prepare() {
    if (this.light) return this.light;
    this.light = new Light();
    this.desk = deskOf(this.app, this);
    this.reader = new LexiconReader(this.desk, this);
    this.view = this.desk.camera.clone();
    return this.light;
  }

  /** A place of a dictionary, with all that is needed to open it there. */
  private async made(dict: Dict, found: Asked, step?: Step): Promise<At> {
    const f = await this.finderOf(dict, step);
    const i = found.i ?? 0;
    const p = found.spot ?? f.place(found.places[i]);
    return { ...found, i, dict, entry: await this.bookOf(dict, p.vol, f, step) };
  }

  get finder() {
    return this.at ? (this.finders.get(this.at.dict.id) ?? null) : null;
  }
  private get head() {
    return this.finder!.head; // (asked while it is open somewhere)
  }

  // =============================================================== got ready before it is asked for
  /** Somebody holds a word: if a dictionary for it is in this browser, it is got ready, down to the page's picture. */
  async warm(word: string, around: string) {
    if (this.on || !this.knows(word)) return;
    const R = this.app.reader;
    const { picked } = R;
    const wanted = () => !this.on && !!picked && R.picked === picked;
    const { dict } = await this.suited(word, around);
    if (!dict || !(await library.partHere(dict, "words"))) return; // (nothing is fetched before somebody asks)
    const f = await this.finderOf(dict);
    const found = f.find(word);
    if (!found || !wanted()) return;
    if (!(await library.partHere(dict, f.place(found.places[0]).vol + 1))) return;
    const at = await this.made(dict, found);
    if (!wanted()) return;
    this.prepare();
    this.getReady(at, R.pickedBox());
  }

  /**
   * Its page is drawn before it opens: nobody is to look at an empty one. most (ms): but no longer than this. What was here
   * already comes at once, and is drawn on its way; after a download there is time.
   */
  private async painted(at: At, most = 120) {
    this.prepare();
    if (!this.on) this.getReady(at, this.app.reader.isOpen ? this.app.reader.pickedBox() : null);
    else if (this.leaving || at.entry === this.entry) return;
    else {
      const f = this.finders.get(at.dict.id);
      if (f)
        this.paint(
          this.pdfPage(at.spot ?? f.place(at.places[at.i]), f),
          this.reader.fine,
          at.entry,
        );
    }
    if (!this.early) return;
    const drawn = this.early.done.catch(() => {});
    await Promise.race([drawn, new Promise((ok) => setTimeout(ok, most))]);
  }

  private getReady(at: At, box: ScreenBox | null = null) {
    const r = this.reader;
    const { entry } = at;
    const { meta, d } = entry;
    // how it will lie, to know how fine its page has to be
    this.alone = !this.app.reader.isOpen;
    this.entry = entry;
    Object.assign(r, { meta, entry, d, reach: OpenBook.reach(d) });
    Object.assign(r, { flagsUp: false, side: 0, both: false });
    this.at = at;
    if (!box) this.from = this.usual;
    const n = this.pdfPage();
    this.lay(box);
    r.s = r.spreadWith(n);
    r.measureView();
    r.computeTexHeight();
    this.see();
    this.at = null;
    this.alone = false;
    this.paint(n, r.fine);
    this.light!.within(() => {
      void r.warm();
      this.desk.shelf.ensureCover(entry); // (its binding, too)
    });
  }

  /** It lies there open, and the next word is held, in it or in your book. */
  foresee(text: string) {
    const { finder, at } = this;
    const found = this.on && finder && this.knows(text) ? finder.find(text) : null;
    if (!found || !finder || !at) return;
    const p = finder.place(found.places[0]);
    if (p.vol !== this.entry.vol || at.entry !== this.entry) return;
    const n = this.pdfPage(p);
    const { fine, pages } = this.reader;
    const has = pages.get(n);
    if (!has || (has.h < 0.92 * fine && !has.pending)) this.paint(n, fine);
  }

  /** A page's picture, before anybody has asked for it (LexiconReader.renderPage takes it). */
  private paint(n: number, height: number, entry = this.entry) {
    const was = this.early;
    if (was && was.n === n && was.height === height && was.entry === entry) return;
    const { d } = entry;
    const { press } = this.app.paperFor(entry.meta);
    const width = Math.round((height * d.Wp) / d.Hp);
    const how = { press: press && { ...press, perCm: height / d.Hp } };
    const done = this.docOf(entry).then((doc) => renderPageToCanvas(doc, n, width, height, how));
    done.catch(() => {});
    this.early = { n, height, done, entry };
  }

  // =============================================================== looking up
  /**
   * A word of your book, or one that was typed, in one of the dictionaries. text: the word, or its entry; null: where it was
   * open last. still: is it wanted yet? → true once it opens; false: something else was asked for meanwhile.
   */
  async lookUp(
    dict: Dict,
    text: string | { places: number[] } | null,
    step?: Step,
    still = () => true,
  ) {
    const R = this.app.reader;
    const { visit, isOpen } = R;
    const turn = ++this.turn;
    const asked = () =>
      turn === this.turn &&
      still() &&
      R.isOpen === isOpen &&
      (!isOpen || (R.visit === visit && R.phase === "reading"));
    let came = false; // (was any of it fetched just now?)
    const tell = (share: number) => {
      came = true;
      step?.(share);
    };
    const f = await this.finderOf(dict, tell);
    const last = chosen().at?.[dict.id] ?? 0;
    const at = (places: number[]): Asked => ({ form: "", sure: true, places });
    const found: Asked | null =
      typeof text === "string"
        ? f.find(text)
        : at(text ? text.places : [last < f.words ? last : 0]);
    if (!found) return false;
    const made = await this.made(dict, found, tell);
    if (asked()) await this.painted(made, came ? 3000 : 120);
    if (!asked()) return false;
    if (!this.on || this.leaving) this.trail = [];
    else this.remember();
    this.go(made);
    return true;
  }

  /**
   * What begins with the letters somebody types, in all of these dictionaries (`many` of each); first of all, if it is a form
   * of one, the word it is of.
   */
  async begins(dicts: Dict[], text: string, many = 6) {
    this.room = Math.max(2, dicts.length); // (they are all asked again at the next letter)
    const all: { dict: Dict; k: number; word: string }[] = [];
    for (const dict of dicts) {
      const f = await this.finderOf(dict).catch(() => null);
      if (!f) continue;
      const got = new Map<string, number>();
      const add = (k: number) => {
        const { word } = f.get(k);
        if (!got.has(word) && got.size < many) got.set(word, k);
      };
      const found = f.find(text);
      if (found?.sure) found.places.forEach(add);
      f.begin(text, 4 * many).forEach(add);
      for (const [word, k] of got) all.push({ dict, k, word });
    }
    return all;
  }
  /** Nobody types any more. */
  rest() {
    this.room = 2;
    this.thin();
  }

  /** Has it a word somebody holds in it? (An abbreviation of the word it stands under is none.) */
  leads(text: string) {
    if (!text || !this.finder) return false;
    return this.head.spell === "grc" ? isGreek(text) : this.finder.has(text);
  }

  /** A word in the dictionary itself: on to that one. */
  async follow(text: string) {
    const { finder, at: now } = this;
    const found = finder?.find(text);
    if (!found || !now || (found.form.length < 2 && !found.sure)) return this.reader.dropPicked();
    // (“λ.”, under λόγος)
    const short = this.head.spell === "grc" && /^.{1,2}$/.test(found.form);
    if (short && this.here?.bare.startsWith(found.form.normalize("NFD")[0]))
      return this.reader.dropPicked();
    await this.goOn(() => this.made(now.dict, found), true);
  }
  /** Back to the word before. */
  async back() {
    const was = this.trail.pop();
    if (was) await this.goOn(() => this.made(was.dict, was));
  }
  /** The form may be of another word: that one. */
  async other(i: number) {
    const { at } = this;
    if (at) await this.goOn(() => this.made(at.dict, { ...at, spot: undefined, i }));
  }
  private async goOn(make: () => Promise<At>, remember = false) {
    const turn = ++this.turn;
    try {
      const at = await make();
      if (this.on && turn === this.turn) await this.painted(at);
      if (!this.on || this.leaving || turn !== this.turn) return;
      if (remember) this.remember();
      this.go(at);
    } catch (error) {
      this.failed(error);
    }
  }
  private remember() {
    if (this.at) this.trail.push(this.at);
    if (this.trail.length > 40) this.trail.shift();
  }
  failed(error: unknown) {
    console.warn("dictionary", error);
    this.app.ui.toast("The dictionary could not be loaded. Try again.", 4000);
  }

  /** It opens there: as it lies, or as another book, if it is in another. */
  private go(at: At) {
    // (the one that is just being put away has gone, then)
    if (this.leaving) this.light!.within(() => this.reader.finishClose());
    if (this.search && this.search.dict.id !== at.dict.id) this.endSearch();
    if (!at.spot) this.near = 0;
    this.at = at;
    if (!this.on) this.bring();
    else if (at.entry !== this.entry) this.change();
    else this.show();
    this.bar();
    // (without a word, it opens here again)
    keep({ at: { ...chosen().at, [at.dict.id]: at.places[at.i] } });
  }

  /** The place it is open at: an entry's, or a find's. */
  get here() {
    const { at, finder } = this;
    return at && finder ? (at.spot ?? finder.place(at.places[at.i])) : null;
  }

  // =============================================================== a search through all of it
  lookFor(q: string) {
    const { dict } = this.at!; // (it lies there)
    const { ui } = this.app;
    if (this.searcher?.dict.id !== dict.id) {
      this.searcher?.leave();
      const tell = () => {
        this.reader.markFinds();
        ui.onText();
      };
      this.searcher = new Searcher(dict, this.head, tell, (error) => this.failed(error));
    }
    this.search = this.searcher.look(q, { vol: this.entry.vol, n: this.reader.pageHere() });
  }
  endSearch() {
    if (!this.search) return;
    this.search = null;
    this.searcher?.stop();
    this.reader.markFinds();
    this.app.ui.syncFinder();
  }
  /** … and nobody will ask any more. */
  private leaveSearch() {
    const { ui } = this.app;
    this.search = null;
    this.searcher?.leave();
    this.searcher = null;
    if (this.alone && ui.panelMode === "book") ui.closePanel();
    ui.syncFinder();
  }

  /** To a find: its page, its column, its line, as it would open at an entry; in another volume, too. */
  async toFind(h: DictHit) {
    const r = this.reader;
    const { head, finder, at: now } = this;
    if (!finder || !now) return;
    // (come closer by hand, one stays so from find to find)
    if (this.lies && Math.abs(r.zoomTarget / this.lies.zoomTarget - 1) > 0.02)
      this.near = (r.pageAt(r.side, r.zoomTarget).cm * r.d.Wp) / head.W;
    const k = typeof h.k === "number" ? h.k : now.places[now.i];
    const v = head.vols[h.vol];
    const page = h.n - v.lead + v.from - 1;
    const spot: Place = { ...finder.place(k), vol: h.vol, page, col: 0, line: 0 };
    const turn = ++this.turn;
    try {
      const at = await this.made(now.dict, { form: "", sure: false, places: [k], spot });
      const { entry } = at;
      const from = (entry.words ??= new Volume(entry.blob));
      const t = await readPage(from, h.n, entry.d.Wp / entry.d.Hp).catch(() => null);
      const [box] = t ? boxes(t, h.a, h.b) : [];
      if (box) {
        const [inner, wide, gut] = head.x;
        const x0 = onRight(entry.d.from, h.n) ? inner : 1 - inner - 2 * wide - gut;
        spot.col = Number(box.x0 > x0 + wide + gut / 2);
        spot.line = (box.line.base - head.top) / head.line - this.lower(page);
      }
      if (this.on && turn === this.turn) await this.painted(at);
      if (!this.on || this.leaving || turn !== this.turn) return;
      if (!this.at?.spot) this.remember(); // (back to there: not to each find on the way)
      this.go(at);
    } catch (error) {
      this.failed(error);
    }
  }

  // =============================================================== it comes
  private bring() {
    const { app } = this;
    const R = app.reader;
    this.prepare();
    if (!R.isOpen) return this.bringAlone();
    if (app.magnifier.enabled) app.toggleMagnifier();
    R.finishFlights(true);
    if (!R.aside) this.was = R.zoomed ? R.spot() : null; // (back to there afterwards)
    const box = R.pickedBox();
    if (R.tool) R.setTool(R.tool); // (what is in your hand is put back)
    if (R.zoomed) R.home();
    if (!box) this.from = this.usual;
    this.on = true;
    this.entry = this.at!.entry;
    this.lay(box);
    this.slid = { ...this.shift };
    R.aside = { ...this.slid, k: this.k };
    app.ui.restChrome();
    this.comes();
  }
  /** No book is open: it comes over the shelf, and has all of the desk. */
  private bringAlone() {
    const { app, desk } = this;
    app.clearPeek();
    this.on = this.alone = true;
    this.entry = this.at!.entry;
    this.from = "below";
    this.lay();
    desk.scene.add(app.lamps.group); // (they come along)
    app.ui.setConsulting(true);
    this.comes();
  }
  /** Another book lies there: that one goes, and this comes. */
  private change() {
    this.changing = true;
    this.light!.within(() => this.reader.finishClose());
    this.changing = false;
    this.still.fresh = false;
    this.entry = this.at!.entry;
    this.lay();
    this.comes();
    if (this.alone) this.app.ui.syncName();
  }
  private comes() {
    const n = this.pdfPage();
    this.page = n;
    this.late = this.down = false;
    this.light!.within(() => {
      const r = this.reader;
      void r.open(this.entry, { at: n });
      r.came = 0;
      r.s = r.sTarget; // (at the word's own page, which is ready: no others that would have to be stood in for)
      r.placeholder.dispose();
      r.placeholder = r.blankPaper;
      this.see();
      r.zoom = r.zoomTarget;
      r.pan.copy(r.panTarget);
      r.shelfPose(r.poses.out);
      r.applyPose(r.poses.out);
      this.desk.aim();
    });
    this.app.invalidate();
  }

  // =============================================================== where it lies, and what it shows
  /** The page of its volume a place is on. */
  private pdfPage(p = this.here!, { head } = this.finder!) {
    const v = head.vols[p.vol];
    return v.lead + p.page - v.from + 1;
  }
  /** How many lines lower than others a page begins, where a letter does. */
  private lower(page: number) {
    return this.head.opens.includes(page) ? this.head.open : 0;
  }
  /** How large a millimetre of it needn't be exceeded (px): so its letters are LETTER high. */
  private get largest() {
    return LETTER / (this.head.em || 3.21);
  }
  /** Where it comes from, for a word that isn't on your page. */
  private get usual() {
    const { width, height } = this.app;
    return height > 1.05 * width ? "below" : "right";
  }

  /** Whose part of the screen is what. box: the word in your book. */
  private lay(box: ScreenBox | null = null) {
    const { app } = this;
    const R = app.reader;
    const { width: W, height: H } = app;
    if (this.alone) {
      this.shift = { x: 0, y: 0 };
      this.desk.frame({ x: 0, y: 0, w: W, h: H });
      this.desk.cameraBase.copy(app.cameraBase); // (from where the shelf was seen: the lamps glide over)
      return this.window();
    }
    // your book as it lies there now (px)
    const b = R.projectBook(R.readFit());
    const { z, x, y } = R.rest;
    const per = R.worldPerPx(z);
    const X = (v: number) => W / 2 + (v - W / 2) * z - x / per;
    const Y = (v: number) => H / 2 + (v - H / 2) * z + y / per;
    const book = { l: X(b.left), r: X(b.right), t: Y(b.top), b: Y(b.bottom) };
    const upright = H > 1.05 * W;
    if (box) {
      const middle = (book.l + book.r) / 2;
      const right = R.solo ? R.side : (box.l + box.r) / 2 > middle;
      const low = (box.t + box.b) / 2 > (book.t + book.b) / 2;
      this.from = upright ? (low ? "below" : "above") : right ? "right" : "left";
    } else if (upright !== ["below", "above"].includes(this.from)) this.from = this.usual; // (the screen was turned)
    const gap = 6;
    if (upright) {
      const h = Math.round(H / 2);
      const below = this.from === "below";
      this.shift = { x: 0, y: below ? H - h - book.b : h - book.t };
      this.desk.frame({ x: 0, y: below ? H - h + gap : 0, w: W, h: h - gap });
    } else {
      const half = (book.r - book.l) / 2; // (of your book: the page you read)
      const column = this.largest * (this.head.x[1] * this.head.W + 2 * AIR);
      const w = Math.round(Math.max(W / 2, Math.min(W - half - 24, column)));
      const right = this.from === "right";
      this.shift = { x: right ? W - w - book.r : w - book.l, y: 0 };
      this.desk.frame({ x: right ? W - w + gap : 0, y: 0, w: w - gap, h: H });
    }
    this.window();
  }
  /** Its camera, but over the whole canvas. */
  private window() {
    const { width: W, height: H } = this.app;
    const { part, camera } = this.desk;
    this.view.fov = camera.fov;
    this.view.aspect = camera.aspect;
    this.view.setViewOffset(part.w, part.h, -part.x, -part.y, W, H);
  }

  /** Its column and line on the screen: as large as the column fills its part, the word a little way down. */
  private see() {
    const r = this.reader;
    const { part } = this.desk;
    const { head } = this;
    const p = this.here!;
    const [inner, col, gut] = head.x;
    const n = this.pdfPage(p);
    const side = r.sideWith(n);
    const mm = head.W;
    const whole = part.w / (mm + 8); // px a mm, if all of the page is to be seen; if its letters are large enough so
    const wide =
      this.alone && whole * head.em > 0.7 * LETTER ? whole : part.w / (col * mm + 2 * AIR);
    const per = this.near || Math.min(this.largest, wide);
    // from its own left edge, of its width
    const a = (side ? inner : 1 - inner - 2 * col - gut) + p.col * (col + gut);
    const half = part.w / per / mm / 2;
    const beyond = 3 / mm; // (so much of the desk beside its outer edge)
    let u = a + col / 2;
    u = side ? Math.min(u, 1 + beyond - half) : Math.max(u, half - beyond);
    if (half > 0.5) u = 0.5;
    const line = head.top + (this.lower(p.page) + p.line) * head.line;
    // (a word at the foot of its page stands lower: there is nothing to see below)
    const tall = part.h / per / head.H;
    const v = Math.max(0.5 * tall - 0.02, Math.min(line + (0.5 - DOWN) * tall, 1.02 - 0.5 * tall));
    const { opens } = this;
    this.opens = 0; // (as large as it has to be)
    r.toSpot({ side, u, v, cm: (per * mm) / r.d.Wp }, true);
    this.opens = (this.near && opens) || r.zoomTarget;
    this.spotAt = { side, a, b: a + col };
    this.keepLying();
    this.centre();
    this.mark(n, a, line);
  }

  /** The column to the middle, as the page really lies (it bends toward the spine): again once its leaf has come down. */
  private centre() {
    if (!this.spotAt) return;
    const r = this.reader;
    const { side, a, b } = this.spotAt;
    const from = r.edgeAt(side, a);
    const to = r.edgeAt(side, b);
    const wide = (to.x - from.x) / Math.min(from.per, to.per);
    if (this.desk.part.w > 1.7 * wide) return; // (there is room for more than the column)
    r.panTarget.x = (from.x + to.x) / 2;
    r.clampPan();
    this.keepLying();
  }
  private keepLying() {
    const { zoomTarget, panTarget } = this.reader;
    this.lies = { zoomTarget, panTarget: panTarget.clone() };
  }

  /** The word over its entry is marked. */
  private mark(n: number, a: number, line: number) {
    const r = this.reader;
    if (!r.active) return;
    this.own = null;
    r.markFinds();
    if (!this.at?.sure) return; // (it isn't in it: here it would stand)
    const go = (t: PageWords) => {
      const { finder, here } = this;
      if (!r.active || this.page !== n || !finder || !here) return;
      // (in a column that wasn't quite full its lines stand a little apart: then it is up to two lines lower. So it is the
      // line there that begins with the word)
      const word = finder.bareOf(here.word).slice(0, 5);
      const near = t.lines.filter(
        (q) =>
          q.base > line - 0.006 &&
          q.base < line + 2.3 * this.head.line &&
          q.x1 > a &&
          q.x0 < a + 0.2,
      );
      const far = (q: { x0: number; base: number }) => Math.abs(q.x0 - a) + Math.abs(q.base - line);
      const own = near.filter(
        (q) =>
          word &&
          Math.abs(q.x0 - a) < 0.03 &&
          finder.bareOf(t.str.slice(q.a, q.b)).startsWith(word),
      );
      const some = own.length ? own : near.filter((q) => Math.abs(q.base - line) < 0.006);
      const l = some.sort((p, q) => far(p) - far(q)).at(0);
      if (!l) return;
      const [from, to] = wordAt(t, l.a) ?? [l.a, l.a + 1];
      const its = boxes(t, from, to).map(({ x0, x1, y0, y1 }) => ({ x0, x1, y0, y1, on: true }));
      this.own = { n, boxes: its };
      r.markFinds();
    };
    const t = r.text?.words(n, go);
    if (t) go(t);
  }

  /** It opens at the word. */
  show() {
    const r = this.reader;
    if (r.phase !== "reading") return; // (it will when it is there: opened)
    this.light!.within(() => {
      r.finishFlights(true);
      this.late = !r.canTurn();
      if (this.late) return;
      r.dropPicked();
      const n = this.pdfPage();
      this.page = n;
      this.down = false;
      const s = r.spreadWith(n);
      if (s !== r.s || r.flights.length) r.goToSpread(s, r.sideWith(n));
      this.see();
    });
    this.desk.invalidate();
  }

  // =============================================================== it goes
  putAway() {
    if (!this.on || this.reader.phase === "closing") return;
    const { app } = this;
    this.turn++;
    app.reader.dropPicked();
    this.leaving = true;
    this.leaveSearch();
    if (this.alone) app.ui.setConsulting(false);
    this.light!.within(() => {
      const r = this.reader;
      r.dropPicked();
      if (r.phase === "opening") r.phase = "reading";
      r.close();
    });
    this.bar();
    app.invalidate();
  }

  /** It has gone (its reader). */
  gone() {
    const { app, alone } = this;
    this.on = this.leaving = this.late = this.alone = false;
    this.at = null;
    this.still.drop();
    this.bar();
    if (!alone) return;
    this.k = this.t = 0;
    app.scene.add(app.lamps.group);
    app.stage.stale = true;
    app.invalidate();
  }

  /** Your book is shut, or another is opened: at once. */
  drop() {
    const { app } = this;
    this.turn++;
    app.reader.aside = null;
    this.was = null;
    app.lamps.group.position.set(0, 0, 0);
    if (this.on) {
      this.leaveSearch();
      if (this.alone && !this.leaving) app.ui.setConsulting(false);
      this.light!.within(() => this.reader.finishClose());
    }
    this.k = this.t = 0;
    app.aim();
  }

  /** The few things over it: other words, back. */
  private bar() {
    const { at, finder } = this;
    if (!this.on || this.leaving || !at || !finder) return this.app.ui.dictionaries.show(null);
    const { x, y, w, h } = this.desk.part;
    const words = at.spot ? [] : at.places.map((k) => finder.place(k).word);
    const { alone } = this;
    this.app.ui.dictionaries.show(
      {
        label: at.dict.label,
        words,
        at: at.i,
        back: this.trail.length > 0,
        others: this.many && !alone && !at.spot,
        alone,
      },
      { l: x, r: x + w, t: y, b: y + h },
    );
  }

  // =============================================================== frame
  /** Every frame, after your book's reader. True while anything moves. */
  update(dt: number, time: number) {
    const { app } = this;
    const R = app.reader;
    if (!this.on && !R.aside) return false;
    let busy = false;
    const to = this.on && !this.leaving ? 1 : 0;
    if (this.t !== to) {
      this.t = clamp(this.t + ((to ? 1 : -1) * dt) / SLIDE, 0, 1);
      this.k = easeInOutCubic(this.t);
      busy = true;
    }
    if (R.aside && this.moveOver(R.aside, dt)) busy = true;
    if (this.on && this.light!.within(() => this.move(dt, time))) busy = true;
    if (!this.on && !this.k && R.aside) {
      R.aside = null;
      app.lamps.group.position.set(0, 0, 0);
      if (this.was && R.isOpen && R.phase === "reading") R.toSpot(this.was, true);
      this.was = null;
      busy = true;
    }
    return busy;
  }
  /** Your book makes room. (Another dictionary may need more, or less.) */
  private moveOver(aside: { x: number; y: number; k: number }, dt: number) {
    const { app, shift, slid } = this;
    let busy = false;
    for (const a of ["x", "y"] as const) {
      if (slid[a] === shift[a]) continue;
      slid[a] += (shift[a] - slid[a]) * (1 - Math.exp(-dt * 11));
      if (Math.abs(slid[a] - shift[a]) < 0.4) slid[a] = shift[a];
      this.still.fresh = false;
      busy = true;
    }
    Object.assign(aside, slid, { k: this.k });
    // the lamps stay where they stand
    const per = app.reader.worldPerPx(app.reader.zoom);
    app.lamps.group.position.set(-slid.x * this.k * per, slid.y * this.k * per, 0);
    return busy;
  }
  private move(dt: number, time: number) {
    const r = this.reader;
    let busy = r.update(dt, time);
    if (!this.on) return busy;
    if (r.phase === "reading" && !r.fan && !r.flights.length && !this.down) {
      this.down = true; // (its leaf lies now)
      if (!r.gesture) this.centre();
    }
    if (this.late && r.phase === "reading" && r.canTurn()) this.show();
    if (this.desk.aim()) busy = true;
    return busy;
  }

  resize() {
    if (!this.on) return;
    this.lay();
    this.slid = { ...this.shift };
    this.light!.within(() => {
      this.reader.resize();
      if (!this.leaving) this.see();
      this.desk.aim();
    });
    this.bar();
  }

  /** Both books onto the canvas, the dictionary under yours. mine: draws yours. stirred: has anything about it changed? */
  draw(renderer: THREE.WebGLRenderer, mine: () => void, stirred: boolean) {
    if (this.alone) return this.drawAlone(renderer, mine);
    const { view, desk, still } = this;
    const light = this.light!;
    const c = desk.camera;
    view.zoom = c.zoom;
    view.position.copy(c.position);
    view.updateProjectionMatrix();
    light.within(() => this.reader.beforeRender(renderer, c));
    renderer.setRenderTarget(null);
    const its = () => light.within(() => renderer.render(desk.scene, view));
    if (stirred || this.k < 1) {
      still.fresh = false;
      its();
      renderer.autoClear = false;
      renderer.clearDepth();
      mine();
    } else {
      if (!still.fresh) {
        const wall = renderer.getClearColor(new THREE.Color());
        renderer.setClearColor(0x000000, 0);
        mine();
        still.take(renderer);
        renderer.setClearColor(wall, 1);
      }
      renderer.clear();
      renderer.autoClear = false;
      renderer.render(still.solid, still.cam);
      its();
      renderer.render(still.rest, still.cam);
    }
    renderer.autoClear = true;
  }

  /** … or that alone, over what is left of the shelf (a picture of it: it stands still meanwhile). */
  private drawAlone(renderer: THREE.WebGLRenderer, mine: () => void) {
    const { desk, k, still } = this;
    const light = this.light!;
    if (k <= 0 || k >= 1) still.fresh = false;
    else if (!still.fresh) {
      mine();
      still.take(renderer);
    }
    light.within(() => this.reader.beforeRender(renderer, desk.camera));
    renderer.setRenderTarget(null);
    if (k <= 0) mine();
    else renderer.clear();
    renderer.autoClear = false;
    if (k > 0 && k < 1) still.fade(renderer, 1 - k);
    renderer.clearDepth();
    light.within(() => renderer.render(desk.scene, desk.camera));
    renderer.autoClear = true;
  }

  /** The graphics were reset. */
  repaint() {
    if (!this.light) return;
    this.still.fresh = false;
    this.desk.shared.paper.restore();
    this.light.within(() => this.reader.repaint());
  }

  // =============================================================== input
  /** Is this its part of the screen? */
  has(x: number, y: number) {
    if (!this.on || this.leaving) return false;
    const { part } = this.desk;
    const by = 3;
    return (
      x >= part.x - by && x <= part.x + part.w + by && y >= part.y - by && y <= part.y + part.h + by
    );
  }

  input(what: "pointerDown" | "pointerMove" | "pointerUp", e: PointerEvent): void;
  input(what: "wheel", e: WheelEvent): void;
  input(what: "pointerDown" | "pointerMove" | "pointerUp" | "wheel", e: MouseEvent) {
    const seen = this.seen(e);
    this.light!.within(() => (this.reader[what] as (e: MouseEvent) => void)(seen));
    this.desk.invalidate();
  }
  /** An event as its reader sees it. */
  private seen<E extends MouseEvent>(e: E): E {
    const { part } = this.desk;
    const own = (its: E[]) => its.map((x) => this.seen(x));
    return new Proxy(e, {
      get: (its, key) => {
        if (key === "clientX") return its.clientX - part.x;
        if (key === "clientY") return its.clientY - part.y;
        const v: unknown = Reflect.get(its, key, its);
        if (typeof v !== "function") return v;
        const ask = (...args: unknown[]): unknown => v.apply(its, args);
        return key === "getCoalescedEvents" || key === "getPredictedEvents"
          ? () => own(ask() as E[])
          : ask;
      },
    });
  }

  key(e: KeyboardEvent) {
    const r = this.reader;
    if (e.ctrlKey || e.metaKey) {
      const c = e.key.toLowerCase();
      if (c === "g" && this.search) r.nextFind(e.shiftKey ? -1 : 1);
      else if (c === "c" && r.picked) this.app.ui.copyPicked();
      else return false;
      return true;
    }
    if (e.key === "Escape") {
      if (r.picked) r.dropPicked();
      else if (this.search) this.endSearch();
      else this.putAway();
      return true;
    }
    if (this.search && (e.key === "Enter" || e.key === "F3")) {
      r.nextFind(e.shiftKey ? -1 : 1);
      return true;
    }
    if (e.key === "Backspace") {
      void this.back();
      return true;
    }
    if (!/^(Arrow|Page|[-+=0 ]$)/.test(e.key)) return false;
    return this.light!.within(() => r.key(e));
  }
}
