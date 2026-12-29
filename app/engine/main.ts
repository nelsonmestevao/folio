// Folio — app bootstrap: renderer, scene, lights, camera framing, input routing, library state.

import type { PDFDocumentProxy } from "pdfjs-dist";
import * as THREE from "three";

import { shorten } from "../lib/messages.ts";
import { signedOut } from "../lib/queries.ts";
import { actionsOf } from "./actions.ts";
import {
  GROUPS,
  layout as arrangeLayout,
  loadShelves,
  newShelfId,
  orderBetween,
  ORDERS,
  reconcileShelves,
  saveShelves,
  seedManualOrder,
  sortBooks,
} from "./arrange.ts";
import type { GroupKey, OrderKey, Shelf as OwnShelf } from "./arrange.ts";
import { makeBackup, openBackup, planRestore, restoreBackup, yoursOf } from "./backup.ts";
import { loadBindings, setDefaultBinding } from "./binding.ts";
import type { BindingKind } from "./binding.ts";
import { restyleBookMaterials } from "./book3d.ts";
import { edgesPicture } from "./bookmats.ts";
import { COVER_V, coverCut, judgeCover } from "./cover.ts";
import { engineState, giveActions } from "./events.ts";
import type { RefusedNote, RestoreAnswer, RestoreAsk } from "./events.ts";
import { loadFonts, loadTypewriter } from "./fonts.ts";
import { UI } from "./interface.ts";
import { isField, isForControl, isPressed, MENUS, TYPED } from "./keys.ts";
import { LampShow } from "./lampshow.ts";
import { fromFor, fromOf, relay } from "./leaves.ts";
import { Lexicon } from "./lexicon.ts";
import { exportAnnotated, filesFromDrop, folderShelves, importFile } from "./library.ts";
import { Lighting } from "./lighting.ts";
import { Loupe } from "./loupe.ts";
import type { Flag, FlagBox } from "./markers.ts";
import { Palette, WALLS } from "./palette.ts";
import type { Theme } from "./palette.ts";
import {
  fromType,
  loadLibraryPaper,
  loadLivingWear,
  loadStrongThrough,
  reliefOf,
  resolvePaper,
  saveLibraryPaper,
  saveLivingWear,
  saveStrongThrough,
} from "./paper.ts";
import { PaperMaps } from "./papermaps.ts";
import { openPdf, renderPageToCanvas, samplePages, TONE_V } from "./pdfdoc.ts";
import { Reader } from "./reader.ts";
import { Shelf, SHELF_Z } from "./shelf.ts";
import type { Entry, PutDown, ShelfRow } from "./shelf.ts";
import { BookSounds } from "./sounds.ts";
import { Stage } from "./stage.ts";
import * as store from "./store.ts";
import { keepChoice } from "./textbook.ts";
import { chooseLook, hexToRgb, luminance } from "./textures.ts";
import { Titles } from "./titles.ts";
import type { BookMeta, Look, PaperChoice, TextChoice } from "./types.ts";
import { countOf, Uploads } from "./uploads.ts";
import type { Lot, Wanted } from "./uploads.ts";

type Timer = ReturnType<typeof setTimeout>;
/** A change to how a book is bound. */
export type LookPatch = Partial<Look>;
/** A change to how the books stand. */
type Arrangement = { group?: GroupKey; order?: OrderKey; reverse?: boolean; plank?: string };
/** What waits for the shelf to settle, or for the open book to be shut: a book to open (one lying open first closes), or books to delete. */
type Pending =
  | {
      id: string;
      at?: number | null;
      page?: number | null;
      remove?: undefined;
      removeMany?: undefined;
    }
  | { remove: BookMeta; id?: undefined; removeMany?: undefined }
  | { removeMany: BookMeta[]; id?: undefined; remove?: undefined };
/** A flag that is raised: on a book of the shelf, or in the open one. */
type Peek = { flag: Flag; where: "shelf" | "reader"; entry?: Entry };
/** A finger or the mouse on the shelf: where it came down, where it was last, how fast it goes (px/s). */
type ShelfPointer = {
  id: number;
  x0: number;
  y0: number;
  t0: number;
  moved: boolean;
  lx: number;
  ly: number;
  lt: number;
  vx: number;
  vy: number;
  type: string;
  /** Along the row, or from shelf to shelf */
  axis: "x" | "y" | null;
  /** It carries a book */
  lift: boolean;
};
/** What the uploads under way have brought so far: the books, and your shelves that they went to. */
type Brought = { last: string | null; moved: number; shelves: Set<OwnShelf> };
type SaveOption = { final?: boolean };

const DEG = Math.PI / 180;
const FOV = 18;

/** Two colours the same but for rounding? */
const near = (a: string, b: string) =>
  hexToRgb(a).every((v, i) => Math.abs(v - hexToRgb(b)[i]) <= 8);

function pref(key: string, fallback: string) {
  try {
    const v = localStorage.getItem("folio." + key);
    return v ?? fallback;
  } catch {
    return fallback;
  }
}
function setPref(key: string, value: string) {
  try {
    localStorage.setItem("folio." + key, value);
  } catch {
    /* not remembered */
  }
}

/** A panel, a popover or a dialog, or something in one */
const inBox = (at: EventTarget | null) =>
  at instanceof Element && !!at.closest(".panel, .pop, dialog");
/** It can't have the focus any more */
const isGone = (at: Element) => !at.isConnected || at.matches(":disabled");

// with these you read on, or look closer: they don't call the bars over the text
const READING_KEYS = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  " ",
  "PageUp",
  "PageDown",
  "+",
  "=",
  "-",
  "0",
  "Control",
  "Shift",
  "Alt",
  "AltGraph",
  "Meta",
  "CapsLock",
]);

/** The first two of a list, and how many more there are */
const some = (all: string[]) =>
  all.length > 2 ? [...all.slice(0, 2), `and ${all.length - 2} more`] : all;

/** Something to say once the page has loaded again */
const SAY = "folio.say";
function keepForReload(words: string, ms: number) {
  try {
    sessionStorage.setItem(SAY, JSON.stringify({ words, ms }));
  } catch {
    // (it is not said then)
  }
}

/** The largest file (bytes) that is fetched only to see the colour of its pages */
const FETCHED_TO_MEASURE = 20e6;
/** An error in words. */
// (what is thrown here are errors, by the browser or by the libraries)
const inWords = (err: unknown) => (err as Error).message || err;

export class App {
  canvas: HTMLCanvasElement;
  isTouch: boolean;
  penSeen: boolean;
  /** The library */
  metas: BookMeta[];
  sort: OrderKey;
  group: GroupKey;
  reverse: boolean;
  plank: string;
  /** Your own shelves */
  shelves: OwnShelf[];
  /** How many pages of a book are written on */
  marks: Map<string, number>;
  libraryPaper: PaperChoice;
  readonly sounds = new BookSounds();
  livingWear: boolean;
  strongThrough: boolean;
  handledCache: WeakMap<BookMeta, { src: string | undefined; bits: Uint8Array }>;
  theme: Theme;
  /** How many frames are still to be drawn */
  dirty: number;
  lastT: number;
  pending: Pending | null;
  private selectionChanged = false;
  clock: number;
  timeScale: number;
  tapMs: number;

  // made in init(), before anything asks for them
  renderer!: THREE.WebGLRenderer;
  maxAniso!: number;
  scene!: THREE.Scene;
  camera!: THREE.PerspectiveCamera;
  cameraBase!: THREE.Vector3;
  palette!: Palette;
  stage!: Stage;
  lamps!: LampShow;
  titles!: Titles;
  shared!: { paper: PaperMaps; edges: THREE.Texture };
  ui!: UI;
  shelf!: Shelf;
  reader!: Reader;
  lighting!: Lighting;
  /** A dictionary, beside the open book or alone */
  lexicon!: Lexicon;
  magnifier!: Loupe;

  // the screen
  w?: number;
  h?: number;
  lightRate!: number;
  /** How often lately a frame came too late (0 … 1) */
  strain!: number;

  // what goes on in the background
  toneBusy?: boolean;
  toneTried?: Set<string>;
  libraryDirty?: boolean;
  turnSave?: (() => void) | null;
  turnSaveT?: Timer;
  paperPrepT?: Timer;
  backing?: boolean;
  importing?: number;
  /** Answers the question before a backup is brought back, while it is open */
  answerRestore?: ((answer: RestoreAnswer) => void) | null;
  imports?: Promise<void>;
  importT?: Timer | 0;
  uploads: Uploads;
  brought: Brought;
  /** ms: when you were last asked to sign in again */
  askedAt?: number;

  // what is held or shown
  peek?: Peek | null;
  peekT?: Timer;
  /** ms, for tests: how long a flag stays raised, and how long a press lifts a book */
  peekMs?: number;
  liftMs?: number;
  liftTimer?: Timer;
  /** The finger that holds the reading glass, and how far from it the glass is */
  lens?: { id: number; x: number; y: number; dx: number; dy: number } | null;
  shelfPointer?: ShelfPointer | null;
  edgeT?: Timer;
  ctrlDown?: boolean;
  /** The key that was pressed last; null: the mouse or a finger was */
  lastKey?: string | null;
  /** Someone went with the keyboard to what has the focus */
  focusByKeys?: boolean;
  /** It only got the focus back, from a box that has closed: Enter and the space bar must not press it */
  gotBack?: boolean;
  /** What someone went to with the keyboard, outside of such a box */
  reached?: Element | null;
  /** What has the focus, also while another window is in front */
  focused?: Element | null;
  rowWheelT?: number;

  // the frames
  /** Something moved besides the dictionary (Lexicon.draw) */
  stirred = true;
  /** The pointers that came down on the dictionary */
  forLexicon = new Set<number>();
  lightUiT?: number;
  lightOnly?: boolean;
  lastRenderT?: number;
  /** advance() is at work */
  stepping?: boolean;

  constructor() {
    this.canvas = document.getElementById("stage") as HTMLCanvasElement; // (mount.ts has just made it, and the inputs below)
    this.isTouch = matchMedia("(pointer: coarse)").matches || navigator.maxTouchPoints > 1;
    this.penSeen = false;
    this.metas = [];
    // (these three are looked up in their lists first)
    this.sort = ORDERS.some((o) => o.key === pref("sort", "added"))
      ? (pref("sort", "added") as OrderKey)
      : "added";
    this.group = GROUPS.some((g) => g.key === pref("group", "none"))
      ? (pref("group", "none") as GroupKey)
      : "none";
    this.reverse = pref("reverse", "0") === "1";
    this.plank = pref("plank", "none");
    this.shelves = loadShelves();
    this.marks = new Map();
    this.libraryPaper = loadLibraryPaper(); // the paper of every book that hasn't one of its own
    this.livingWear = loadLivingWear(); // books wear as you read them (an option in Settings)
    this.strongThrough = loadStrongThrough(); // the other side's print shows more than it would (another)
    this.handledCache = new WeakMap();
    this.theme = WALLS.some((w) => w.key === pref("theme", "light"))
      ? (pref("theme", "light") as Theme)
      : "light";
    this.dirty = 3;
    this.lastT = performance.now() / 1000;
    this.pending = null;
    this.clock = 0; // app time in seconds (scaled), drives every animation
    this.timeScale = 1; // debugging: < 1 for slow motion
    this.brought = { last: null, moved: 0, shelves: new Set() };
    this.uploads = new Uploads({
      send: (wanted, choice, step) => this.sendBook(wanted, choice, step),
      turn: (work) => this.queueImport(0, async () => (await work(), await this.uploaded())),
      tell: () => this.tellUploads(),
    });
    this.tapMs = 450; // longest press that still counts as a tap
  }

  async init() {
    // canvas text needs the faces loaded before any spine / cover is drawn
    await loadFonts();

    this.initRenderer();
    this.initScene();
    this.ui = new UI(this);
    this.shelf = new Shelf(this);
    this.lexicon = new Lexicon(this);
    this.reader = new Reader(this);
    // (few books have typed notes: nothing waits for their letters)
    void loadTypewriter().then((ok) => ok && this.reader.isOpen && this.reader.redrawTyped());
    this.lighting = new Lighting(this);
    this.magnifier = new Loupe();
    this.shelf.onSelect = (e) => this.onSelect(e);
    this.setTheme(null, true);
    this.syncArrangement();
    this.shelf.onRowChange = (row) => this.onRowChange(row);
    this.shelf.setPlank(this.plank, this.theme === "dark");
    this.resize();
    this.bindInput();
    store.openNotebook(
      {
        onPage: (id, page, strokes, was) => {
          const { ink } = this.reader;
          if (this.reader.active && ink.bookId === id) ink.adopt(page, was, strokes);
        },
        onRefused: ({ bookId }, why) => this.noteRefused("marks", why, bookId),
        onBookmarkRefused: (why, bookId) => this.noteRefused("bookmark", why, bookId),
        onSignedOut: () => this.signedOut(),
        onChange: () => this.syncNotes(),
        onUnsafe: (err) => {
          console.error("notes", err);
          this.ui.toast(
            "This browser has no room for your notes. Stay here until they are sent.",
            9000,
          );
        },
      },
      () => this.loadFlags(),
    );
    giveActions(actionsOf(this));
    engineState.set({ ready: true });
    await this.loadLibrary();
    this.openAsked();
    this.sayKept();
    store.watchBooks((what) => this.onBooks(what));
    this.lighting.restore(); // the room light left on last time
    this.ui.syncLight();
    store.persist();
    requestAnimationFrame((t) => this.frame(t));
    setTimeout(() => this.reader.warm(), 1500); // the open book's parts and shaders, before the first one opens
  }

  // ================================================================= renderer & scene
  initRenderer() {
    const r = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.setClearColor(0x000000, 0);
    r.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = r;
    this.maxAniso = Math.min(8, r.capabilities.getMaxAnisotropy());
    this.canvas.addEventListener("webglcontextlost", (e) => e.preventDefault()); // (it comes back)
    this.canvas.addEventListener("webglcontextrestored", () => this.repaint());
  }

  /**
   * The system took the graphics chip away for a while, as an iPad may from an app in the background. What is still in
   * memory three.js sends again by itself; this draws again what was only kept on the chip.
   */
  repaint() {
    loadBindings(this.renderer, () => this.invalidate());
    this.shared.paper.restore();
    this.lighting.beams.restore();
    this.stage.stale = true;
    this.reader.repaint();
    this.lexicon.repaint();
    this.invalidate();
  }

  initScene() {
    const scene = new THREE.Scene();
    this.scene = scene;
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 1, 1200);
    this.cameraBase = new THREE.Vector3(0, 0, 54);

    this.palette = new Palette();
    this.stage = new Stage(this); // what the books stand on
    scene.add(this.stage.mesh);
    this.lamps = new LampShow(this); // the candle and the lamps
    scene.add(this.lamps.group);
    this.titles = new Titles(this); // the titles, in a row behind the books
    scene.add(this.titles.group);

    // shared textures / materials
    const redraw = () => this.invalidate();
    // (a paper's picture loads when a book opens, or once you rest on a book on the shelf: onSelect)
    const paper = new PaperMaps(this.renderer, {
      aniso: this.maxAniso,
      changed: redraw,
      relief: reliefOf,
    });
    loadBindings(this.renderer, redraw); // cloth and leather
    this.shared = { paper, edges: edgesPicture(this.maxAniso, redraw) };
  }

  get width() {
    return this.w || window.innerWidth;
  }
  get height() {
    return this.h || window.innerHeight;
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.w = w;
    this.h = h;
    this.lightRate = 30; // how often a second moving light is drawn; frame() lowers it where the device can't keep up
    this.strain = 0;
    const ratio = Math.min(window.devicePixelRatio || 1, 2); // (another screen, or the browser's own zoom, changes it)
    if (this.renderer.getPixelRatio() !== ratio) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // framing: books ≈ 64 % of the height, but always show a few volumes either side
    const tanH = Math.tan((FOV * DEG) / 2);
    const bookH = 24.3 * 0.8;
    const aspect = w / h;
    const dH = bookH / (0.64 * 2 * tanH);
    const minW = aspect < 0.8 ? 27 : 34;
    const dW = minW / (2 * tanH * aspect);
    const dist = Math.max(dH, dW);
    const centerPx = h * 0.515;
    const yOff = ((centerPx - h / 2) / h) * 2 * tanH * dist;
    this.cameraBase.set(0, yOff, SHELF_Z + dist);
    this.camera.position.copy(this.cameraBase);
    this.camera.updateProjectionMatrix();
    if (this.stage) this.stage.stale = true;
    this.magnifier &&
      this.magnifier.setSize(
        w,
        h,
        this.renderer.getPixelRatio(),
        this.renderer.capabilities.maxTextureSize,
      );
    this.titles.layout();
    if (this.reader) this.reader.resize();
    if (this.lexicon) this.lexicon.resize();
    this.invalidate();
  }

  worldPerPx(z: number) {
    const dist = this.cameraBase.z - z;
    return (2 * Math.tan((FOV * DEG) / 2) * dist) / this.height;
  }

  invalidate() {
    this.dirty = Math.max(this.dirty, 2);
    this.stirred = true;
  }

  // ================================================================= library
  async loadLibrary(selectId?: string | null, { animate = false } = {}) {
    let counted = true;
    try {
      this.metas = await store.listBooks();
    } catch (err) {
      counted = !!this.metas.length;
      console.error("books", err); // (they come as soon as there is an answer: onBooks)
      this.ui.toast(`Your books could not be loaded. ${inWords(err)}`, 9000);
    }
    // books from before one type system for every spine were given a random style (serif, mono or sans): they
    // take the house style once; a style picked later in Details stays
    const retype = this.metas.filter((m) => m.look && (m.look.type || 0) < 2);
    for (const m of retype) {
      m.look = { ...m.look, spineStyle: "serif", type: 2 };
      // and the foils that stood apart from the rest (coral, mint) become gold
      if (["#e58a6a", "#9fd0c0"].includes(m.look.accent)) m.look.accent = "#d9ab5f";
    }
    if (retype.length) store.putBooks(retype).catch((e) => console.warn("retype", e));
    this.marks = store.countMarks();
    const laid: BookMeta[] = [];
    for (const m of this.metas) if (await this.lay(m)) laid.push(m);
    if (laid.length) store.putBooks(laid).catch((e) => console.warn("lay", e));
    if (reconcileShelves(this.shelves, this.metas)) saveShelves(this.shelves);
    if (!selectId) {
      const recent = [...this.metas].sort((a, b) => (b.openedAt || 0) - (a.openedAt || 0))[0];
      selectId = recent ? recent.id : null;
    }
    this.arrange(selectId, { animate });
    if (counted) this.ui.setCount(this.metas.length);
    this.ui.syncPanel();
    this.syncNotes();
    this.invalidate();
    this.backfillPaperTone();
    this.loadFlags();
  }

  /** Back from signing in: the book that was open opens again. */
  openAsked() {
    const id = new URLSearchParams(location.search).get("book");
    if (!id) return;
    history.replaceState(null, "", location.pathname);
    this.openBookById(id);
  }

  /** What was still to say when the page loaded anew */
  sayKept() {
    try {
      const kept = sessionStorage.getItem(SAY);
      sessionStorage.removeItem(SAY);
      if (!kept) return;
      const { words, ms } = JSON.parse(kept);
      this.ui.toast(words, ms);
    } catch {
      // (a browser that keeps nothing has nothing to say)
    }
  }

  /** Something did not work: say why, or ask to sign in if that is why. */
  failed(what: string, err: unknown) {
    if (signedOut(err)) this.ui.askSignIn(`${what} Sign in again`);
    else this.ui.toast(`${what} ${inWords(err)}`, 6000);
  }

  noteRefused(what: string, why: string, bookId: string) {
    const title = this.metas.find((m) => m.id === bookId)?.title ?? "a book that is gone";
    this.ui.toast(`Your ${what} in “${shorten(title)}” could not be saved. ${why}`, 9000);
  }

  /** What waits to be sent, and what will not go: the account menu shows it. */
  syncNotes() {
    const { marks, bookmarks, left } = store.notesStatus();
    const trouble = [marks?.trouble, bookmarks?.trouble];
    const refused = (
      [
        ["marks", marks],
        ["bookmark", bookmarks],
      ] as const
    ).flatMap(([what, status]): RefusedNote[] =>
      (status?.refused ?? []).map(({ bookId, page, why, bookGone }) => ({
        key: `${what}/${bookId}/${page}`,
        what,
        bookId,
        page,
        title: this.metas.find((m) => m.id === bookId)?.title ?? "",
        why,
        bookGone,
      })),
    );
    const was = engineState.get().notes;
    engineState.set({
      notes: {
        waiting: left + (marks?.waiting ?? 0) + (bookmarks?.waiting ?? 0),
        late: trouble.includes("later"),
        signedOut: trouble.includes("signed-out"),
        // (the same list while nothing about it is new)
        refused: JSON.stringify(refused) === JSON.stringify(was.refused) ? was.refused : refused,
      },
    });
  }

  /** The session has ended. The notes wait here, and reading goes on. */
  signedOut() {
    const now = performance.now();
    if (now - (this.askedAt ?? -Infinity) < 60_000) return; // (every try to send them says so)
    this.askedAt = now;
    this.ui.askSignIn("Sign in again to save your notes");
  }

  /** Your bookmarks stand out of the books on the shelf, too. */
  async loadFlags() {
    if (!this.metas.some((m) => m.bookmarkCount && !m.bookmarks)) return;
    try {
      for (const m of await store.loadAllBookmarks()) {
        const e = this.shelf.all.get(m.id);
        if (e && e !== this.shelf.hiddenEntry) this.shelf.syncMarkers(e);
      }
    } catch (err) {
      console.warn("bookmarks", err); // (they are asked for again with the next list)
    }
    this.invalidate();
  }

  /** The list came again, with books that others added or took away, or with other titles. */
  onBooks({ moved, renamed, rights }: store.BookNews) {
    for (const m of renamed) this.shelf.refreshEntry(m);
    if (renamed.length) {
      this.titles.set(this.shelf.entries.map((e) => e.meta));
      this.ui.syncName();
    }
    if (renamed.length || rights) this.ui.syncPanel();
    if (moved && this.reader.isOpen) this.libraryDirty = true;
    else if (moved && this.shelf.lift)
      setTimeout(() => this.onBooks({ moved, renamed: [], rights: false }), 1000);
    else if (moved) {
      const cur = this.currentMeta();
      this.loadLibrary(cur && cur.id, { animate: true });
    }
    this.invalidate();
  }

  /**
   * A cover printed on the outside is not a page inside as well (leaves.ts): when that has changed for a book, or more is
   * known about it, its pages are laid on the leaves anew. Whether anything changed (then it wants saving).
   */
  async lay(meta: BookMeta) {
    let kept = false;
    const r = this.reader;
    const open = r.isOpen && r.meta.id === meta.id;
    if (meta.cut == null && fromFor(meta) > 1) {
      // (you wrote on page 1: it stays inside too)
      const none = new Map();
      const marks = open
        ? r.ink.marks
        : meta.markedPages
          ? await store.getMarks(meta.id).catch(() => none)
          : none;
      if ((marks.get(1) || []).length) {
        meta.cut = 1;
        kept = true;
      }
    }
    const to = fromFor(meta);
    if (to === fromOf(meta) || (open && r.phase !== "reading")) return kept; // (one just being opened: once it is shut)
    relay(meta, to);
    store.layBookmarks(meta);
    if (open) r.relaid(to);
    else this.shelf.relaid(meta);
    return true;
  }

  /**
   * The colour of a book's pages (a scan's yellowed leaves), for its page block on the shelf: measured in the background
   * for the books that you opened in this browser, one at a time, never while one is being read (its own pages come
   * first) and not the large files, which would all have to be fetched from the server (they get it when opened). A book
   * that is added here was measured then (library.ts).
   */
  async backfillPaperTone() {
    if (this.toneBusy) return;
    this.toneBusy = true;
    const tried = (this.toneTried = this.toneTried || new Set());
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    try {
      for (;;) {
        await wait(1200);
        while (this.reader.active) await wait(2500);
        // (page 1 is outside: is it a cover, and what comes behind it?)
        const unsure = (x: BookMeta) =>
          x.look &&
          x.look.coverMode === "image" &&
          x.pages > 1 &&
          (x.cut == null || x.coverV !== COVER_V);
        // (the books you are reading first)
        const m = this.metas
          .filter((x) => x.openedAt && !tried.has(x.id))
          .filter((x) => !(x.pageTone || x.toneV! >= TONE_V) || x.inner == null || unsure(x))
          .sort((a, b) => (b.openedAt || 0) - (a.openedAt || 0))[0];
        if (!m) break;
        tried.add(m.id);
        if (m.size > FETCHED_TO_MEASURE) {
          if (unsure(m) && m.pageTone)
            await this.judge(m, null).catch((err) => console.warn("cover", m.title, err));
          continue;
        }
        const blob = await store.getFile(m.id).catch(() => null);
        if (!blob) continue;
        let doc = null;
        try {
          doc = await openPdf(await blob.arrayBuffer());
          if (unsure(m)) await this.judge(m, doc);
          if ((m.pageTone || m.toneV! >= TONE_V) && m.inner != null) continue;
          const { tone, inner } = await samplePages(doc, fromOf(m));
          // the library may have been reloaded meanwhile: write to the book as it is now
          const cur = this.metas.find((x) => x.id === m.id);
          if (!cur) continue;
          cur.inner ??= inner;
          const toned = !tone || cur.pageTone;
          if (!cur.pageTone) cur.toneV = TONE_V; // (if there is none to be found, that is known now)
          if (!toned) cur.pageTone = tone;
          await store.putBook(cur);
          const e = this.shelf.all.get(cur.id);
          if (e) e.meta.inner = cur.inner;
          if (toned) continue;
          if (e) {
            e.meta.pageTone = tone;
            if (e !== this.shelf.hiddenEntry) this.shelf.syncPaper(e);
          }
          this.invalidate();
        } catch (err) {
          console.warn("paper tone", m.title, err);
        } finally {
          if (doc) doc.destroy();
        }
      }
    } finally {
      this.toneBusy = false;
    }
  }

  /**
   * Page 1 is on the outside of this book: is that right (cover.ts)? If it only got there by its colour, as it did before
   * COVER_V 2, it comes back inside and the book gets a cloth like any other; what you chose yourself stays. A page of print
   * is inside either way. `doc` is null for a very large file: its cover's picture and its paper's colour have to do.
   */
  async judge(meta: BookMeta, doc: PDFDocumentProxy | null) {
    let canvas: HTMLCanvasElement;
    if (doc) {
      const { width, height } = (await doc.getPage(1)).getViewport({ scale: 1 });
      canvas = await renderPageToCanvas(doc, 1, 1024, Math.round((1024 * height) / width));
    } else {
      const cover = await store.getCover(meta.id);
      if (!cover) return; // (no picture was kept: nothing to judge by)
      const pic = await createImageBitmap(cover);
      canvas = document.createElement("canvas");
      canvas.width = pic.width;
      canvas.height = pic.height;
      canvas.getContext("2d")!.drawImage(pic, 0, 0);
      pic.close();
    }
    const v = await judgeCover(canvas, doc, meta.pageTone);
    canvas.width = canvas.height = 1;
    const cut = v.text ? 1 : (meta.cut ?? (doc ? await coverCut(doc) : undefined));
    const cur = this.metas.find((x) => x.id === meta.id); // (the library may have been reloaded meanwhile)
    const r = this.reader;
    if (!cur || !cur.look || cur.look.coverMode !== "image") return;
    if (r.isOpen && r.meta.id === cur.id) {
      this.toneTried!.delete(cur.id); // (its pages stay where they are while you read: again when it is shut)
      return;
    }
    const wrong = cur.coverV !== COVER_V && v.filled && !v.designed;
    if (cur.cut !== 1) cur.cut = cut;
    cur.coverV = COVER_V;
    if (wrong) {
      const was = chooseLook(cur.id, cur.title, { ...v, designed: true });
      const { cloth, ink, accent, coverMode } = chooseLook(cur.id, cur.title, v);
      // (a cloth of your own choice stays)
      this.setLook(
        cur,
        near(cur.look.cloth, was.cloth) ? { cloth, ink, accent, coverMode } : { coverMode },
      );
    } else {
      await this.lay(cur);
      await store.putBook(cur);
    }
  }

  // ---------------------------------------------------------------- flags
  /**
   * A tap on a flag. The first only raises it and shows where it leads, so a stray tap never takes you away;
   * tapping it again (or its label) goes there, keeping your place to go back to.
   */
  flagTap(hit: { flag: Flag; entry?: Entry }, where: Peek["where"]) {
    const pk = this.peek;
    if (pk && pk.where === where && pk.flag.key === hit.flag.key && pk.entry === hit.entry) {
      this.goToFlag();
      return;
    }
    this.clearPeek();
    this.peek = { ...hit, where };
    if (where === "shelf") this.shelf.liftFlag(hit.entry!, hit.flag.key);
    this.ui.showFlagTip(hit.flag);
    clearTimeout(this.peekT);
    this.peekT = setTimeout(() => this.clearPeek(), this.peekMs || 6000);
    this.invalidate();
  }

  clearPeek() {
    const pk = this.peek;
    if (!pk) return;
    this.peek = null;
    clearTimeout(this.peekT);
    if (pk.where === "shelf") this.shelf.liftFlag(pk.entry!, null);
    this.ui.hideFlagTip();
    this.invalidate();
  }

  goToFlag() {
    const pk = this.peek;
    if (!pk) return;
    this.clearPeek();
    if (pk.where === "reader") this.reader.jumpTo(pk.flag.spread);
    else if (!this.reader.isOpen) {
      this.ui.closePanel();
      this.reader.open(pk.entry!, { at: pk.flag.page });
    }
  }

  /** Keep a raised flag's label beside it (or drop the flag when it has gone from view). */
  placePeek() {
    const pk = this.peek;
    if (!pk) return;
    let box: FlagBox | null = null;
    if (pk.where === "reader") box = this.reader.isOpen ? this.reader.flagBox(pk.flag.key) : null;
    else if (!this.reader.isOpen) {
      const it = this.shelf.flagBoxes(pk.entry).find((x) => x.flag.key === pk.flag.key);
      box = it ? it.box : null;
    }
    if (!box) this.clearPeek();
    else this.ui.placeFlagTip(box);
  }

  /** Stand the books on the shelf as the current grouping and order say. */
  arrange(selectId: string | null = null, { animate = false } = {}) {
    const L = arrangeLayout(this.metas, {
      group: this.group,
      order: this.sort,
      reverse: this.reverse,
      shelves: this.shelves,
      marks: this.marks,
    });
    this.shelf.setLayout(L, selectId, { animate });
    this.titles.set(this.shelf.entries.map((e) => e.meta));
    this.syncArrangement();
  }

  /** How the books stand, for the menu that says so. */
  syncArrangement() {
    const { group, sort: order, reverse } = this;
    const { shelves } = engineState.get();
    const mine = this.shelves.map(({ id, name }) => ({
      id,
      name,
      count: this.metas.filter((m) => m.shelf === id).length,
    }));
    engineState.set({
      arrangement: { group, order, reverse, label: this.arrangeLabel() },
      shelves: JSON.stringify(mine) === JSON.stringify(shelves) ? shelves : mine,
    });
  }

  arrangeLabel() {
    const g = GROUPS.find((x) => x.key === this.group) || GROUPS[0];
    const o = ORDERS.find((x) => x.key === this.sort) || ORDERS[0];
    return `${g.title} · ${o.short}${this.reverse ? " ↓" : ""}`;
  }

  /** Change how the books stand: { group, order, reverse, plank }. The books glide to their new places. */
  async setArrangement(patch: Arrangement) {
    if (patch.plank) {
      this.plank = patch.plank;
      setPref("plank", this.plank);
      this.shelf.setPlank(this.plank, this.theme === "dark");
    }
    if (patch.group) {
      this.group = patch.group;
      setPref("group", this.group);
    }
    if (patch.order) {
      if (
        patch.order === "manual" &&
        this.sort !== "manual" &&
        !this.metas.some((m) => m.order != null)
      ) {
        // "My order" starts from the order the shelf shows now
        store
          .putBooks(seedManualOrder(sortBooks(this.metas, this.sort, this.reverse, this.marks)))
          .catch((e) => console.warn("save order", e));
      }
      this.sort = patch.order;
      setPref("sort", this.sort);
    }
    if (patch.reverse != null) {
      this.reverse = !!patch.reverse;
      setPref("reverse", this.reverse ? "1" : "0");
    }
    this.syncArrangement();
    if (patch.group || patch.order || patch.reverse != null) {
      if (this.reader.isOpen) {
        this.libraryDirty = true;
        return;
      }
      if (patch.order === "marked") this.marks = store.countMarks();
      const cur = this.currentMeta();
      this.arrange(cur && cur.id, { animate: true });
    }
    this.invalidate();
  }

  // ---------------------------------------------------------------- paper
  /** A book's paper, ready for the renderer: its own, or the library's (paper.ts). */
  paperFor(meta: BookMeta) {
    return resolvePaper(meta.paper || (meta.text && meta.text.sheet) || this.libraryPaper, {
      scanTone: meta.pageTone || null,
      lived: this.livingWear ? this.livedWear(meta) : 0,
      type: fromType(meta),
      strong: this.strongThrough,
    });
  }

  /**
   * Give a book its own paper (settings, see paper.fullSettings), or back to the library's (null). `final`:
   * the change is done (a slider let go): save it and stand the shelf again (a new weight is a new thickness).
   * While the slider moves, an open book shows it at once.
   */
  setBookPaper(meta: BookMeta, settings: PaperChoice | null, { final = true }: SaveOption = {}) {
    if (settings) meta.paper = { ...settings };
    else delete meta.paper;
    if (this.reader.isOpen && this.reader.meta === meta) this.reader.applyPaper(!final);
    if (!final) return;
    store.putBook(meta).catch(() => {});
    this.repaper();
  }

  /** The library's paper (every book without its own). */
  setLibraryPaper(settings: PaperChoice, { final = true }: SaveOption = {}) {
    this.libraryPaper = { ...settings };
    if (this.reader.isOpen && !this.reader.meta.paper) this.reader.applyPaper(!final);
    if (!final) return;
    saveLibraryPaper(this.libraryPaper);
    this.repaper();
  }

  setLivingWear(on: boolean) {
    this.livingWear = !!on;
    saveLivingWear(this.livingWear);
    if (this.reader.isOpen) this.reader.applyPaper();
    this.repaper();
  }

  setStrongThrough(on: boolean) {
    this.strongThrough = !!on;
    saveStrongThrough(this.strongThrough);
    if (this.reader.isOpen) this.reader.applyPaper();
    this.invalidate();
  }

  /** Papers changed: page blocks recoloured, and books whose paper got thicker or thinner rebuilt. */
  repaper() {
    if (this.reader.isOpen) {
      // the open book keeps its shape until it is closed
      this.libraryDirty = true;
      for (const e of this.shelf.all.values())
        if (e !== this.shelf.hiddenEntry) this.shelf.syncPaper(e);
      return;
    }
    const cur = this.currentMeta();
    this.arrange(cur && cur.id);
    this.invalidate();
  }

  /** Wear from reading (0…1): grows with the pages turned by hand, ≈ 0.15 after reading a 600-page book once. */
  livedWear(meta: BookMeta) {
    return 1 - Math.exp(-(meta.turns || 0) / 1800);
  }

  /** Whether leaf k of a book has been turned by hand (books wear as you read them). */
  handled(meta: BookMeta, k: number) {
    const bits = this.handledBits(meta);
    return k >= 0 && (bits[k >> 3] & (1 << (k & 7))) !== 0;
  }

  handledBits(meta: BookMeta) {
    let c = this.handledCache.get(meta);
    if (!c || c.src !== meta.handled) {
      const n = Math.ceil(Math.ceil((meta.pages || 1) / 2) / 8);
      const bits = new Uint8Array(n);
      try {
        if (meta.handled) {
          const raw = atob(meta.handled);
          for (let i = 0; i < Math.min(n, raw.length); i++) bits[i] = raw.charCodeAt(i);
        }
      } catch {
        /* start afresh */
      }
      c = { src: meta.handled, bits };
      this.handledCache.set(meta, c);
    }
    return c.bits;
  }

  /** A leaf turned by hand: remember it and count the turn (saved a moment later). */
  noteTurn(meta: BookMeta, k: number) {
    const bits = this.handledBits(meta);
    if (k >> 3 < bits.length) bits[k >> 3] |= 1 << (k & 7);
    meta.handled = btoa(String.fromCharCode(...bits));
    this.handledCache.get(meta)!.src = meta.handled;
    meta.turns = (meta.turns || 0) + 1;
    clearTimeout(this.turnSaveT);
    this.turnSave = () => {
      this.turnSave = null;
      store.putBook(meta).catch(() => {});
    };
    this.turnSaveT = setTimeout(() => this.turnSave && this.turnSave(), 2000);
  }

  /** The app is being put away or closed: whatever was still waiting to be saved is saved at once. */
  saveNow() {
    clearTimeout(this.turnSaveT);
    if (this.turnSave) this.turnSave();
    this.reader.saveNow();
  }

  // ---------------------------------------------------------------- your shelves
  createShelf(name: string) {
    const s = { id: newShelfId(), name: (name || "").trim().slice(0, 40) || "New shelf" };
    this.shelves.push(s);
    saveShelves(this.shelves);
    this.relayout(null, true);
    return s;
  }

  renameShelf(id: string, name: string) {
    const s = this.shelves.find((x) => x.id === id);
    const n = (name || "").trim().slice(0, 40);
    if (!s || !n) return;
    s.name = n;
    saveShelves(this.shelves);
    const books = this.metas.filter((m) => m.shelf === id);
    for (const m of books) m.shelfName = n;
    store.putBooks(books).catch(() => {});
    this.relayout();
  }

  moveShelf(id: string, dir: number) {
    const i = this.shelves.findIndex((x) => x.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= this.shelves.length) return;
    [this.shelves[i], this.shelves[j]] = [this.shelves[j], this.shelves[i]];
    saveShelves(this.shelves);
    this.relayout();
  }

  async deleteShelf(id: string) {
    const changed = this.metas.filter((m) => m.shelf === id);
    for (const m of changed) {
      m.shelf = null;
      m.shelfName = null;
      m.section = null;
    }
    await store.putBooks(changed);
    this.shelves = this.shelves.filter((x) => x.id !== id);
    saveShelves(this.shelves);
    this.relayout();
  }

  /** Put a book on one of your shelves (null: on none). One shelf per book. */
  async setBookShelf(meta: BookMeta, shelfId: string | null, section: string | null = null) {
    const s = this.shelves.find((x) => x.id === shelfId);
    // sections belong to a shelf: a book changing shelves leaves its section behind
    if ((meta.shelf || null) !== (s ? s.id : null) || section != null)
      meta.section = s && section ? section : null;
    meta.shelf = s ? s.id : null;
    meta.shelfName = s ? s.name : null;
    await store.putBook(meta);
    this.relayout(meta.id);
  }

  /** A book's section on its shelf ('' or null: none). */
  async setBookSection(meta: BookMeta, name: string | null) {
    const v = (name || "").trim().slice(0, 60) || null;
    if ((meta.section || null) === v) return;
    meta.section = meta.shelf ? v : null;
    await store.putBook(meta);
    this.relayout(meta.id);
  }

  /** Rename a section of a shelf (every book in it); an empty name dissolves it. */
  async renameSection(shelfId: string, from: string, to: string) {
    const v = (to || "").trim().slice(0, 60) || null;
    const books = this.metas.filter((m) => m.shelf === shelfId && m.section === from);
    if (!books.length || v === from) return;
    for (const m of books) m.section = v;
    await store.putBooks(books);
    this.relayout();
  }

  /** Re-stand the books after a change, keeping the face-out book (or `selectId`). */
  relayout(selectId: string | null = null, toNewShelf = false) {
    this.syncArrangement();
    this.ui.syncPanel();
    if (this.reader.isOpen) {
      this.libraryDirty = true;
      return;
    }
    const cur = this.currentMeta();
    this.arrange(selectId || (cur && cur.id), { animate: true });
    if (toNewShelf && this.group === "shelves") this.shelf.goToRow(this.shelves.length - 1);
    this.invalidate();
  }

  onRowChange(row: ShelfRow) {
    this.titles.set(row.entries.map((e) => e.meta));
    this.ui.setShelfName?.(this.shelf.mode === "case" ? row.label : null, !row.entries.length);
  }

  sortedMetas() {
    return sortBooks(this.metas, this.sort, this.reverse, this.marks);
  }

  currentMeta() {
    if (this.reader.isOpen) return this.reader.meta;
    const e = this.shelf.entries[this.shelf.selected];
    return e ? e.meta : null;
  }

  onSelect(entry: Entry) {
    // A rebuild can put the book face out at once. While scrolling, wait for it to turn.
    if (this.shelf.p === this.shelf.selected && entry.yaw === 0) {
      this.selectionChanged = false;
      this.ui.setShelfBook(entry.meta);
    } else if (!this.selectionChanged) {
      this.selectionChanged = true;
      this.ui.setShelfBook(null);
    }
    if (this.peek && this.peek.where === "shelf" && this.peek.entry !== entry) this.clearPeek();
    // its paper's maps, ready by the time it opens: once you've rested on it a moment (not for every book scrolled
    // past, nor at launch)
    clearTimeout(this.paperPrepT);
    const type = this.paperFor(entry.meta).type;
    this.paperPrepT = setTimeout(() => this.shared.paper.prepare(type), 2500);
    if (this.theme === "color") this.setTheme(entry.look);
  }

  /** The theme's colours, or a book's ('color'). */
  setTheme(look: Look | null | undefined, now = false) {
    this.ui.setTheme(this.theme);
    this.palette.set(this.theme, look, now);
    this.invalidate();
  }

  /** The wall: plaster ('light'), black ('dark'), or the colour of the book you are at ('color'). */
  setWall(theme: Theme) {
    this.theme = theme;
    setPref("theme", theme);
    const e = this.shelf.entries[this.shelf.selected];
    this.setTheme(this.reader.isOpen ? this.reader.entry!.look : e && e.look);
    this.shelf.setPlank(this.plank, this.theme === "dark");
  }

  selectBook(id: string) {
    if (this.reader.isOpen) return;
    this.shelf.selectById(id);
  }

  openSelected() {
    if (this.reader.isOpen || !this.shelf.entries.length) return;
    const e = this.shelf.entries[this.shelf.selected];
    if (!e) return;
    this.ui.closePanel();
    if (Math.abs(this.shelf.p - this.shelf.selected) > 0.02 || Math.abs(e.yaw) > 0.05) {
      // let the book finish turning face-out first
      this.pending = { id: e.meta.id };
      this.shelf.select(this.shelf.selected);
      return;
    }
    this.reader.open(e);
  }

  openBookById(id: string, page?: number | null) {
    const meta = this.metas.find((m) => m.id === id);
    if (!meta) return;
    if (this.reader.isOpen) {
      if (this.reader.meta.id === id) {
        if (page) this.reader.goToPage(page);
        return;
      }
      this.pending = { id, page };
      this.lexicon.drop();
      this.reader.close();
      return;
    }
    // opened at a page: where you were reading is kept to go back to
    this.pending = { id, at: page || null };
    this.selectBook(id);
  }

  async onReaderClosed(entry: Entry) {
    this.ui.onClosed();
    if (this.magnifier.enabled) this.toggleMagnifier();
    if (this.theme === "color") this.setTheme(this.shelf.entries[this.shelf.selected]?.look);
    if (await this.lay(entry.meta)) await store.putBook(entry.meta).catch(() => {});
    if (this.pending && this.pending.remove) {
      const meta = this.pending.remove;
      this.pending = null;
      this.removeBook(meta);
      return;
    }
    if (this.pending && this.pending.removeMany) {
      const metas = this.pending.removeMany;
      this.pending = null;
      this.removeBooks(metas);
      return;
    }
    if (this.libraryDirty) {
      // books were added or the order changed while reading
      this.libraryDirty = false;
      await this.loadLibrary(entry && entry.meta.id);
    }
    if (this.pending && this.pending.id) {
      const { id, page } = this.pending;
      this.pending = null;
      this.openBookById(id, page);
    }
  }

  async updateMeta(meta: BookMeta, { retexture = false } = {}) {
    await store.putBook(meta);
    if (retexture) this.retexture(meta);
    this.invalidate();
  }

  /** Print its cover and its spine anew. */
  retexture(meta: BookMeta) {
    this.shelf.refreshEntry(meta);
    this.titles.set(this.shelf.entries.map((e) => e.meta));
    this.invalidate();
  }

  /** Another title or author, for everyone. It shows at once, and goes back when the server doesn't take it. */
  async renameBook(meta: BookMeta, names: { title: string; author: string }) {
    const { title, author } = meta;
    Object.assign(meta, names);
    this.retexture(meta);
    try {
      await store.rename(meta, names);
    } catch (err) {
      console.error("rename", err);
      if (meta.title === names.title && meta.author === names.author) {
        Object.assign(meta, { title, author });
        this.retexture(meta);
      }
      this.ui.syncName();
      this.ui.syncPanel();
      this.failed("The new name could not be saved.", err);
    }
  }

  setLook(meta: BookMeta, patch: LookPatch) {
    const look = { ...meta.look, ...patch };
    if (patch.cloth) {
      const dark = luminance(look.cloth) < 0.3;
      look.ink = dark ? "#efebe2" : "#1f1d1a";
      if (dark && luminance(look.accent) < 0.3) look.accent = "#d9ab5f";
      if (!dark && luminance(look.accent) > 0.4) look.accent = "#1d1b19";
    }
    meta.look = look;
    const e = this.shelf.all.get(meta.id);
    if (e) e.look = look;
    if (patch.coverMode) {
      if (meta.coverV !== COVER_V && meta.cut !== 1) delete meta.cut; // (a page of print, perhaps: to be looked at)
      meta.coverV = COVER_V;
      this.recover(meta);
    }
    this.updateMeta(meta, { retexture: true });
    if (this.reader.isOpen && this.reader.meta === meta) {
      this.reader.applyPaper(); // (the open book's boards are dressed there, too)
      this.reader.syncFlags();
    }
    if (this.theme === "color") this.setTheme(look);
  }

  /** Its cover went outside or came back in. */
  async recover(meta: BookMeta) {
    if (await this.lay(meta)) await store.putBook(meta).catch(() => {});
    if (this.toneTried) this.toneTried.delete(meta.id);
    this.backfillPaperTone(); // (what isn't known about it yet)
  }

  /** Bind every book in cloth or leather, and new books too. */
  async setMaterialAll(kind: BindingKind) {
    setDefaultBinding(kind);
    for (const meta of this.metas) {
      if ((meta.look.material || "cloth") === kind) continue;
      meta.look = { ...meta.look, material: kind };
      const e = this.shelf.entries.find((x) => x.meta.id === meta.id);
      if (e) {
        e.meta = meta;
        e.look = meta.look;
        if (e.mats) restyleBookMaterials(e.mats, meta.look);
      }
      await store.putBook(meta);
    }
    this.invalidate();
  }

  async removeBook(meta: BookMeta) {
    if (this.reader.isOpen && this.reader.meta.id === meta.id) {
      this.pending = { remove: meta };
      this.lexicon.drop();
      this.reader.close();
      return;
    }
    try {
      await store.deleteBook(meta.id);
    } catch (err) {
      console.error("remove", err);
      this.failed(`“${meta.title}” could not be removed.`, err);
      return;
    }
    const row = this.shelf.entries;
    const idx = this.shelf.selected;
    const next = row[idx + 1] || row[idx - 1];
    await this.loadLibrary(next && next.meta.id !== meta.id ? next.meta.id : null);
  }

  /** Delete several books at once (the index's select mode): the open one closes first; the library reloads once. */
  async removeBooks(metas: BookMeta[]) {
    if (!metas.length) return;
    const ids = new Set(metas.map((m) => m.id));
    if (this.reader.isOpen && ids.has(this.reader.meta.id)) {
      this.pending = { removeMany: metas };
      this.lexicon.drop();
      this.reader.close();
      return;
    }
    try {
      for (const m of metas) await store.deleteBook(m.id);
    } catch (err) {
      console.error("remove", err);
      this.failed("Not all of them could be removed.", err);
    }
    const cur = this.currentMeta();
    await this.loadLibrary(cur && !ids.has(cur.id) ? cur.id : null);
  }

  async exportBook(meta: BookMeta) {
    try {
      this.ui.toast("Exporting…", 6000);
      const { blob, name, count } = await exportAnnotated(meta);
      if (await this.giveFile(new File([blob], name, { type: "application/pdf" }), meta.title))
        this.ui.toast(count ? `Exported with ${count} mark${count === 1 ? "" : "s"}` : "Exported");
    } catch (err) {
      console.error(err);
      this.ui.toast("Export failed: " + inWords(err));
    }
  }

  /** Hand a file over: on a tablet to its share sheet, else as a download. False: it was turned down. */
  async giveFile(file: File, title: string, tapped = false): Promise<boolean> {
    if (navigator.canShare && this.isTouch && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title });
        return true;
      } catch (err) {
        const { name } = err as Error; // (the browser's own)
        if (name === "AbortError") return false;
        // (it took longer to make than a tap counts for: one more)
        if (name === "NotAllowedError" && !tapped)
          return (await this.ui.offer(file.name)) ? this.giveFile(file, title, true) : false;
      }
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 120000);
    return true;
  }

  /** Everything in one file (backup.ts). */
  async backUp() {
    if (this.backing) return;
    this.backing = true;
    try {
      this.saveNow();
      const yours = yoursOf(this.metas);
      if (!yours.length) return this.ui.toast("No book here is yours to save yet", 4000);
      const file = await makeBackup(yours, (i, n, title) =>
        this.ui.toast(title || "Backup", 60000, (i + 0.5) / n),
      );
      this.ui.hideToast();
      if (await this.giveFile(file, "Folio"))
        this.ui.toast(`${yours.length} ${yours.length === 1 ? "book" : "books"} saved`, 3000);
    } catch (err) {
      console.error("backup", err);
      this.ui.toast("The backup failed: " + inWords(err), 7000);
    } finally {
      this.backing = false;
    }
  }

  /** … and brought back: what is missing here is added, nothing is taken away. */
  bringBack(file: File) {
    return this.queueImport(1, async () => {
      if (!(await store.whoAmI())) return this.ui.askSignIn("Sign in to add books");
      const back = await openBackup(file);
      if (!back) return this.ui.toast("That is not a Folio backup", 5000);
      this.saveNow();
      // (the shelf is everyone's: the settings come along only where you have nothing of your own yet)
      const fresh = !this.shelves.length && !this.metas.some((m) => m.openedAt);
      const step = (i: number, n: number, title: string) =>
        this.ui.toast(title, 60000, (i + 0.5) / n);
      const plan = await planRestore(back, this.metas, step);
      this.ui.hideToast();
      const { adds, others, here } = plan;
      const answer = adds ? await this.askRestore({ adds, others, here, fresh }) : "all";
      if (!answer) return;
      const add = answer === "all";
      const res = await restoreBackup(back, this.metas, plan, { add, fresh }, step);
      const counts = [
        add && `${res.added.length} added`,
        res.joined && `${res.joined} already here`,
        res.left && `${res.left} not added`,
        res.lost.length && `missing: ${some(res.lost.map((title) => shorten(title))).join(", ")}`,
      ].filter(Boolean);
      const words = [counts.join(", "), ...some(res.problems)].join(". ");
      const ms = res.lost.length || res.problems.length ? 12000 : 3000;
      if (res.settings) {
        keepForReload(words, ms);
        location.reload(); // (the settings came along: they count from the start)
        return;
      }
      this.shelves = loadShelves();
      this.ui.toast(words, ms);
      if (this.reader.isOpen) {
        this.metas = await store.listBooks();
        this.libraryDirty = true;
        if (res.marked.includes(this.reader.meta.id)) await this.reader.loadNotes();
      } else await this.loadLibrary(res.added.length ? res.added[res.added.length - 1].id : null);
    });
  }

  /** Its books would be on everyone's shelf: nothing is sent before you say so (restore-dialog.tsx). */
  askRestore(ask: RestoreAsk) {
    this.ui.closePopovers();
    engineState.set({ restore: ask });
    return new Promise<RestoreAnswer>((done) => {
      this.answerRestore = (answer) => {
        this.answerRestore = null;
        engineState.set({ restore: null });
        done(answer);
      };
    });
  }

  pickFiles() {
    if (store.me() === null) return this.ui.askSignIn("Sign in to add books");
    const input = document.getElementById("file-input") as HTMLInputElement;
    input.value = "";
    input.click();
  }

  pickFolder() {
    if (store.me() === null) return this.ui.askSignIn("Sign in to add books");
    const input = document.getElementById("folder-input") as HTMLInputElement;
    input.value = "";
    input.click();
  }

  pickBackup() {
    if (store.me() === null) return this.ui.askSignIn("Sign in to bring a backup back");
    (document.getElementById("backup-input") as HTMLInputElement).click();
  }

  // ---------------------------------------------------------------- books to add
  /** They are shown first: nothing goes out before you say so (upload-dialog.tsx). */
  async choose(lots: Lot[]) {
    // (without an answer the dialog opens all the same: the server says no, if it has to)
    if (store.me() === undefined) await store.whoAmI().catch(() => {});
    if (store.me() === null) return this.ui.askSignIn("Sign in to add books");
    if (!this.uploads.running && !engineState.get().uploads.open)
      this.uploads.sweep("added", "known", "unfit");
    this.uploads.add(lots);
    this.openUploads();
  }

  addFiles(files: File[]) {
    const back = files.filter((f) => /\.zip$/i.test(f.name));
    for (const f of back) this.bringBack(f);
    files = files.filter((f) => !back.includes(f));
    const place = this.shelfInView();
    if (files.length) return this.choose(files.map((file) => ({ file, place })));
  }

  /** In the bookcase, new books go onto the shelf you are looking at, unless you pick another. */
  shelfInView() {
    const id = this.shelf.mode === "case" ? this.shelf.row.shelfId : null;
    return this.shelves.find((x) => x.id === id) ?? null;
  }

  /**
   * Add a whole folder as one of your shelves; its subfolders become sections on it. Several folders (dropped
   * together) give several shelves. A shelf of the same name gets the new books; books already in the library
   * that stand on no shelf join it.
   */
  addFolder(files: File[], pathOf?: (file: File) => string) {
    const groups = folderShelves(files, pathOf);
    if (!groups.length) return this.ui.toast("No books in that folder", 2600);
    // without folder paths (an older iPad) the files still make one new shelf; loose files dropped beside
    // folders are added the ordinary way
    const only = groups.length === 1;
    const place = this.shelfInView();
    return this.choose(
      groups.flatMap(({ name, files: all, sectionOf }): Lot[] => {
        if (!name && !only) return all.map((file) => ({ file, place }));
        const shelf = name.trim().slice(0, 40) || (only ? "New shelf" : null);
        return all.map((file) => ({ file, shelf, section: sectionOf.get(file) }));
      }),
    );
  }

  openUploads() {
    this.ui.closePopovers();
    this.ui.hideToast();
    this.syncArrangement(); // (the dialog lists your shelves)
    this.tellUploads(true);
  }

  /** What was only chosen is left out, and what is on its way goes on. What failed stays, to be tried again. */
  closeUploads() {
    this.uploads.place = undefined;
    this.tellUploads(false);
    this.uploads.sweep("chosen", "unfit");
    if (!this.uploads.running) this.uploads.sweep("added", "known");
  }

  placeUploads(id: string | null) {
    this.uploads.putAt(this.shelves.find((x) => x.id === id) ?? null);
  }

  startUploads(choice: TextChoice) {
    if (this.uploads.items.some((x) => x.text && x.stage === "chosen")) keepChoice(choice);
    void this.uploads.run(choice);
  }

  tellUploads(open = engineState.get().uploads.open) {
    const { items, running, signedOut, lot, place } = this.uploads;
    engineState.set({
      uploads: { open, items, running: !!running, signedOut, place: place?.id ?? null },
    });
    // (with the dialog closed, the foot of the screen says how far they are)
    const now = !open && items.find((x) => x.stage === "going");
    if (!now) return;
    const left = items.filter((x) => lot.includes(x.id) && x.stage === "waiting").length;
    this.ui.toast(now.name, 60000, (lot.length - left - 1 + now.share) / lot.length);
  }

  /** One of the files: a book on the server, and on your shelf for it. */
  async sendBook(wanted: Wanted, choice: TextChoice, step: (x: number) => void) {
    const { file, shelf, shelfId, section } = wanted;
    const { brought } = this;
    const s = shelf == null ? null : this.shelfCalled(shelf, shelfId);
    if (s) brought.shelves.add(s);
    const last = Math.max(0, ...this.metas.map((m) => m.order || 0));
    const placed = {
      shelf: s?.id ?? null,
      shelfName: s?.name ?? null,
      section,
      order: this.sort === "manual" ? last + 1024 : null,
    };
    const { meta, known } = await importFile(file, this.metas, choice, placed, step);
    if (!known) {
      if (!this.metas.includes(meta)) this.metas.push(meta);
      brought.last = meta.id;
      if (s) this.importTick(meta.id);
    } else if (s && !meta.shelf) {
      Object.assign(meta, { shelf: s.id, shelfName: s.name, section });
      await store.putBook(meta);
      brought.moved++;
    }
    return { known };
  }

  /** The shelf that was picked, else the one of that name, or a new one. It is shown straight away, and fills. */
  shelfCalled(name: string, id: string | null = null) {
    const its = (x: OwnShelf) => x.name.toLowerCase() === name.toLowerCase();
    let s = this.shelves.find((x) => x.id === id) ?? this.shelves.find(its);
    if (!s) {
      s = { id: newShelfId(), name };
      this.shelves.push(s);
      saveShelves(this.shelves);
    }
    if (this.brought.shelves.has(s)) return s;
    if (this.group !== "shelves") {
      this.group = "shelves";
      setPref("group", this.group);
      this.syncArrangement();
    }
    if (!this.reader.isOpen) {
      this.arrange(null, { animate: true });
      this.goToShelf(s);
    }
    return s;
  }

  goToShelf(s: OwnShelf) {
    const i = this.shelf.rows.findIndex((r) => r.shelfId === s.id);
    if (i >= 0 && i !== this.shelf.r) this.shelf.goToRow(i);
  }

  /** All of them are done: stand the new books on the shelf, and say how it went where the dialog doesn't. */
  async uploaded() {
    const { last, moved, shelves } = this.brought;
    this.brought = { last: null, moved: 0, shelves: new Set() };
    clearTimeout(this.importT);
    this.importT = 0;
    const { items, lot } = this.uploads;
    const { added, known, failed } = countOf(items.filter((x) => lot.includes(x.id)));
    const fine = !known && !failed;
    // (nothing to read there that these few words don't say)
    if (fine && !items.some((x) => x.stage === "chosen" || x.stage === "unfit"))
      this.closeUploads();
    if (!engineState.get().uploads.open) {
      const names = [...shelves].map((s) => `“${s.name}”`).join(", ");
      const said = [
        added && `${added} added${names && ` to ${names}`}`,
        known && `${known} already here`,
        failed && `${failed} could not be added`,
      ].filter(Boolean);
      this.ui.toast(said.join(", "), failed ? 12000 : 3000, null, failed ? "uploads" : null);
    }
    if (!last && !moved) return;
    if (this.reader.isOpen) {
      this.libraryDirty = true;
      return;
    }
    await this.loadLibrary(last ?? this.currentMeta()?.id);
    const shown = [...shelves].at(-1);
    if (shown) this.goToShelf(shown);
  }

  /** While a folder comes in: stand the new books on the shelf every couple of seconds. */
  importTick(id: string) {
    if (this.reader.isOpen || this.importT) return;
    this.importT = setTimeout(() => {
      this.importT = 0;
      if (this.reader.isOpen || this.shelf.lift) return;
      const cur = this.currentMeta();
      const r = this.shelf.r;
      this.arrange(this.shelf.entries.length ? cur && cur.id : id, { animate: true });
      if (this.shelf.r !== r && r < this.shelf.rows.length) this.shelf.goToRow(r);
      this.ui.setCount(this.metas.length);
    }, 1800);
  }

  /**
   * One lot of books comes in at a time: the uploads, or a backup. What comes meanwhile waits its turn; `count`: it says
   * so, of that many. `importing`: how many lots are still to be done.
   */
  queueImport(count: number, work: () => Promise<void>) {
    if (this.importing && count) this.ui.toast(`${count} more to come`, 1600);
    this.importing = (this.importing || 0) + 1;
    this.imports = (this.imports || Promise.resolve())
      .then(work)
      .catch((err) => {
        console.error("import", err);
        this.failed("Import failed.", err);
        // (some may have come in before)
        this.shelves = loadShelves();
        if (!this.reader.isOpen) return this.loadLibrary(this.currentMeta()?.id);
        this.libraryDirty = true;
      })
      .finally(() => this.importing!--);
    return this.imports;
  }

  toggleMagnifier() {
    this.magnifier.enabled = !this.magnifier.enabled;
    if (this.magnifier.enabled) this.magnifier.point(this.width / 2, this.height / 2, true);
    this.ui.setMagnifier(this.magnifier.enabled);
    this.reader.onZoomSettled(); // (finer pages for it to look at)
    this.invalidate();
  }

  // ================================================================= input
  bindInput() {
    const c = this.canvas;
    window.addEventListener("resize", () => this.resize());
    // moved to another screen: the same size, but other pixels
    const watch = () =>
      matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener(
        "change",
        () => (this.resize(), watch()),
        { once: true },
      );
    watch();
    document.addEventListener("gesturestart", (e) => e.preventDefault());
    document.addEventListener("dblclick", (e) => e.preventDefault(), { passive: false });
    c.addEventListener("contextmenu", (e) => e.preventDefault());
    const input = document.getElementById("file-input") as HTMLInputElement;
    input.addEventListener("change", () => {
      const files = [...(input.files || [])];
      input.value = ""; // (so that the same file can be chosen again)
      if (files.length) this.addFiles(files);
    });
    const back = document.getElementById("backup-input") as HTMLInputElement;
    back.addEventListener("change", () => {
      const [file] = back.files || [];
      back.value = "";
      if (file) this.bringBack(file);
    });
    const folder = document.getElementById("folder-input") as HTMLInputElement;
    folder.addEventListener("change", () => {
      const files = [...(folder.files || [])];
      folder.value = "";
      if (files.length) this.addFolder(files);
    });

    c.addEventListener("pointerdown", (e) => this.onPointerDown(e));
    window.addEventListener("pointermove", (e) => this.onPointerMove(e));
    window.addEventListener("pointerup", (e) => this.onPointerUp(e));
    window.addEventListener("pointercancel", (e) => this.onPointerUp(e));
    c.addEventListener("wheel", (e) => this.onWheel(e), { passive: false });
    window.addEventListener("keydown", (e) => this.onKey(e));
    // (which of the two moved the focus: see keys.ts)
    window.addEventListener("pointerdown", (e) => this.onPress(e), true);
    window.addEventListener("keydown", (e) => this.onAnyKey(e), true);
    window.addEventListener("focusin", (e) => this.onFocus(e));
    // (when the window goes to the back, what has the focus keeps it)
    window.addEventListener("focusout", ({ target }) => {
      if (document.activeElement !== target) this.focused = null;
    });
    // is Ctrl (⌘) really held? a pinch on a touchpad only says so (see wheelZoom)
    for (const type of ["keydown", "keyup"] as const)
      window.addEventListener(type, (e) => (this.ctrlDown = e.ctrlKey || e.metaKey), true);
    window.addEventListener("blur", () => (this.ctrlDown = false));
    window.addEventListener("pagehide", () => this.saveNow());
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) this.saveNow();
      else {
        this.lastT = performance.now() / 1000;
        this.invalidate();
      }
    });

    // drag & drop
    let dragDepth = 0;
    window.addEventListener("dragenter", (e) => {
      if (![...(e.dataTransfer?.types || [])].includes("Files")) return;
      dragDepth++;
      engineState.set({ dropping: true });
    });
    window.addEventListener("dragleave", () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (!dragDepth) engineState.set({ dropping: false });
    });
    window.addEventListener("dragover", (e) => e.preventDefault());
    window.addEventListener("drop", (e) => {
      e.preventDefault();
      dragDepth = 0;
      engineState.set({ dropping: false });
      const files = [...(e.dataTransfer?.files || [])];
      const items = e.dataTransfer?.items;
      // a dropped folder becomes a shelf (the entries must be taken while the event lasts)
      const walk =
        items && items.length && (items[0] as Partial<DataTransferItem>).webkitGetAsEntry
          ? filesFromDrop(items)
          : null;
      if (walk)
        walk
          .then<unknown>(({ pairs, hasFolder }) => {
            if (!hasFolder) return files.length && this.addFiles(files);
            const paths = new Map(pairs);
            return this.addFolder(
              pairs.map((p) => p[0]),
              (f) => paths.get(f)!,
            );
          })
          .catch<unknown>(() => files.length && this.addFiles(files));
      else if (files.length) this.addFiles(files);
    });
  }

  ndc(x: number, y: number) {
    return new THREE.Vector2((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1);
  }

  /** A dictionary is out: a touch on its part of the screen is for it, one on your book for that (gestures.ts: aside). */
  besideDown(e: PointerEvent) {
    if (this.lexicon.alone && this.ui.chromeHidden && e.clientY < 70) return this.ui.pokeChrome();
    try {
      this.canvas.setPointerCapture?.(e.pointerId);
    } catch {
      /* as below */
    }
    if (document.activeElement && document.activeElement !== document.body)
      (document.activeElement as HTMLElement).blur();
    const shut = !!this.ui.panelMode;
    if (shut) this.ui.closePanel();
    if (this.ui.closePopovers() || shut) return;
    if (this.lexicon.has(e.clientX, e.clientY)) {
      this.forLexicon.add(e.pointerId);
      this.lexicon.input("pointerDown", e);
    } else if (this.reader.isOpen) this.reader.pointerDown(e);
  }

  onPointerDown(e: PointerEvent) {
    if (this.lexicon.on) return this.besideDown(e);
    if (
      this.reader.isOpen &&
      this.ui.chromeHidden &&
      (e.clientY < 70 || e.clientY > this.height - 90) &&
      !this.reader.hitBook(e.clientX, e.clientY)
    ) {
      this.ui.pokeChrome(); // a touch at the top or bottom edge brings the bars back (but a page's corner is there to be taken hold of)
      return;
    }
    try {
      this.canvas.setPointerCapture?.(e.pointerId);
    } catch {
      /* a pointer the browser no longer tracks: carry on without capture */
    }
    if (document.activeElement && document.activeElement !== document.body)
      (document.activeElement as HTMLElement).blur();
    const beside = this.ui.panelMode && e.pointerType !== "mouse"; // (a tap beside a panel closes it, and turns nothing)
    if (beside) this.ui.closePanel();
    // a touch beside a popover closes it, and does nothing else: no page turns, and the tool in hand leaves no mark
    if (this.ui.closePopovers()) return;
    if (this.lens) {
      // two fingers move and zoom the page, glass or not
      const l = this.lens;
      this.lens = null;
      this.reader.pointerDown({
        pointerId: l.id,
        pointerType: "touch",
        clientX: l.x,
        clientY: l.y,
        timeStamp: e.timeStamp,
      });
    } else if (
      this.magnifier.enabled &&
      this.reader.isOpen &&
      e.pointerType === "touch" &&
      !this.reader.tool &&
      !this.reader.pointers.size
    ) {
      // take hold of it where the finger is; anywhere else, it comes to the finger
      const m = this.magnifier;
      const on = m.holds(e.clientX, e.clientY);
      this.lens = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        dx: on ? m.target.x - e.clientX : 0,
        dy: on ? m.target.y - e.clientY : -70,
      };
      m.point(e.clientX + this.lens.dx, e.clientY + this.lens.dy);
      this.invalidate();
      return;
    }
    if (this.reader.isOpen) {
      this.reader.pointerDown(e);
      if (beside && this.reader.gesture) this.reader.gesture.quiet = true;
      return;
    }
    const sp: ShelfPointer = {
      id: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      t0: performance.now(),
      moved: false,
      lx: e.clientX,
      ly: e.clientY,
      lt: performance.now(),
      vx: 0,
      vy: 0,
      type: e.pointerType,
      axis: null,
      lift: false,
    };
    this.shelfPointer = sp;
    // press and hold a book to lift it and carry it to a new place
    clearTimeout(this.liftTimer);
    this.liftTimer = setTimeout(() => {
      if (this.shelfPointer !== sp || sp.moved || this.reader.isOpen) return;
      const hit = this.shelf.pick(this.ndc(sp.x0, sp.y0));
      if (!hit || !hit.entry || hit.entry.row !== this.shelf.r) return;
      if (this.shelf.liftStart(hit.entry, sp.x0)) {
        sp.lift = true;
        navigator.vibrate && navigator.vibrate(8);
      }
    }, this.liftMs || 430);
  }

  onPointerMove(e: PointerEvent) {
    if (this.lexicon.on) {
      const free = e.pointerType === "mouse" && !e.buttons;
      if (this.lexicon.alone && free && e.clientY < 80) this.ui.pokeChrome();
      const its = free ? this.lexicon.has(e.clientX, e.clientY) : this.forLexicon.has(e.pointerId);
      if (its) return this.lexicon.input("pointerMove", e);
      if (this.lexicon.alone) return;
    }
    if (this.reader.isOpen && e.pointerType === "mouse" && !e.buttons) {
      // the mouse near the top or the bottom brings the bars; while you're close to the text, only right at the edge, and if it stays
      const near = this.reader.zoomed;
      clearTimeout(this.edgeT);
      if (e.clientY < (near ? 60 : 80) || e.clientY > this.height - (near ? 60 : 110)) {
        if (near && this.ui.chromeHidden)
          this.edgeT = setTimeout(() => this.reader.isOpen && this.ui.pokeChrome(), 200);
        else this.ui.pokeChrome();
      }
    }
    if (this.magnifier.enabled && this.reader.isOpen) {
      if (this.lens && this.lens.id === e.pointerId) {
        this.magnifier.point(e.clientX + this.lens.dx, e.clientY + this.lens.dy);
        this.lens.x = e.clientX;
        this.lens.y = e.clientY;
        this.invalidate();
        return;
      }
      if (e.pointerType === "mouse") {
        this.magnifier.point(e.clientX, e.clientY);
        this.invalidate();
      }
    }
    if (this.reader.isOpen) {
      this.reader.pointerMove(e);
      return;
    }
    const sp = this.shelfPointer;
    if (sp && sp.id === e.pointerId) {
      const dx = e.clientX - sp.x0;
      const dy = e.clientY - sp.y0;
      const now = performance.now();
      const dt = Math.max(1, now - sp.lt);
      sp.vx = sp.vx * 0.5 + ((e.clientX - sp.lx) / dt) * 1000 * 0.5;
      sp.vy = sp.vy * 0.5 + ((e.clientY - sp.ly) / dt) * 1000 * 0.5;
      sp.lx = e.clientX;
      sp.ly = e.clientY;
      sp.lt = now;
      if (sp.lift) {
        this.shelf.liftMove(e.clientX);
        return;
      }
      if (!sp.moved && Math.hypot(dx, dy) > 6) {
        sp.moved = true;
        clearTimeout(this.liftTimer);
        this.clearPeek();
        // up and down moves between the bookcase's shelves; sideways browses
        sp.axis = this.shelf.mode === "case" && Math.abs(dy) > Math.abs(dx) * 1.2 ? "y" : "x";
        if (sp.axis === "y") this.shelf.rowDragStart();
        else this.shelf.dragStart();
      }
      if (sp.moved) {
        if (sp.axis === "y") this.shelf.rowDragMove(dy);
        else this.shelf.dragMove(dx);
      }
      return;
    }
    if (e.pointerType === "mouse" && !e.buttons) this.shelfHover(e.clientX, e.clientY);
  }

  onPointerUp(e: PointerEvent) {
    if (this.forLexicon.delete(e.pointerId)) {
      if (this.lexicon.on) this.lexicon.input("pointerUp", e);
      return;
    }
    if (this.lens && this.lens.id === e.pointerId) {
      this.lens = null;
      return;
    }
    if (this.reader.isOpen) {
      this.reader.pointerUp(e);
      return;
    }
    const sp = this.shelfPointer;
    if (!sp || sp.id !== e.pointerId) return;
    this.shelfPointer = null;
    clearTimeout(this.liftTimer);
    if (sp.lift) {
      this.placeLifted(this.shelf.liftEnd());
      return;
    }
    if (sp.moved) {
      const still = performance.now() - sp.lt > 80;
      if (sp.axis === "y") this.shelf.rowDragEnd(still ? 0 : sp.vy);
      else this.shelf.dragEnd(still ? 0 : sp.vx);
      return;
    }
    if (e.type === "pointercancel") return;
    // tap / click on the shelf: the face-out book opens; a spine is brought forward first; a section's label
    // brings that section; a shelf's name plate opens the shelf's settings
    // a flag on the face-out book: the first tap raises it, a second opens the book there
    const fh = this.shelf.pickFlag(e.clientX, e.clientY);
    if (fh) return void this.flagTap(fh, "shelf");
    this.clearPeek();
    const hit = this.shelf.pick(this.ndc(e.clientX, e.clientY));
    if (!hit) return;
    if (hit.tab) return void this.shelf.select(hit.tab.section.from);
    if (hit.plate) return void this.ui.openShelfPanel(hit.plate.row);
    if (hit.entry!.row !== this.shelf.r) {
      // a book on another shelf of the bookcase: go there
      this.shelf.selectById(hit.entry!.meta.id);
      return;
    }
    const i = this.shelf.entryIndex(hit.entry!);
    if (i === this.shelf.selected && Math.abs(hit.entry!.yaw) < 0.3) this.openSelected();
    else this.shelf.select(i);
  }

  /** A carried book was put down: give it its place in your own order. */
  placeLifted(res: PutDown | null) {
    if (!res) return Promise.resolve();
    let changed: BookMeta[];
    // on your own shelves a book can be carried into another section
    const meta = res.entry.meta;
    const newSection = res.section !== undefined && (meta.section || "") !== res.section;
    if (newSection) meta.section = res.section || null;
    if (this.sort !== "manual") {
      // from now on the shelf keeps the order you make; start from what it shows (with the move)
      const shown: BookMeta[] = [];
      for (const r of this.shelf.rows) for (const e of r.entries) shown.push(e.meta);
      const rest = this.metas.filter((m) => !shown.includes(m));
      changed = seedManualOrder([...shown, ...rest]);
      this.sort = "manual";
      this.reverse = false;
      setPref("sort", this.sort);
      setPref("reverse", "0");
      this.syncArrangement();
    } else {
      res.entry.meta.order = orderBetween(res.prev && res.prev.meta, res.next && res.next.meta);
      changed = [res.entry.meta];
    }
    if (newSection && !changed.includes(meta)) changed.push(meta);
    this.titles.set(this.shelf.entries.map((x) => x.meta));
    if (newSection) {
      // a section may have emptied: stand the shelf again from the books
      this.arrange(meta.id, { animate: true });
    }
    this.invalidate();
    return store.putBooks(changed).catch((e) => console.warn("save order", e));
  }

  shelfHover(x: number, y: number) {
    const hit = this.shelf.pickFlag(x, y) || this.shelf.pick(this.ndc(x, y));
    this.canvas.style.cursor = hit ? "pointer" : "default";
  }

  onWheel(e: WheelEvent) {
    e.preventDefault();
    if (this.lexicon.has(e.clientX, e.clientY)) return this.lexicon.input("wheel", e);
    if (this.lexicon.alone) return; // (on its way)
    if (this.reader.isOpen) {
      this.reader.wheel(e);
      return;
    }
    // in the bookcase, a vertical wheel moves between shelves (one shelf per gesture)
    if (this.shelf.mode === "case" && Math.abs(e.deltaY) > Math.abs(e.deltaX) * 1.5) {
      const now = performance.now();
      if (Math.abs(e.deltaY) > 4 && now - (this.rowWheelT || 0) > 380)
        this.shelf.stepRow(e.deltaY > 0 ? 1 : -1);
      if (Math.abs(e.deltaY) > 4) this.rowWheelT = now;
      return;
    }
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    this.shelf.wheel(e.deltaMode === 1 ? d * 30 : d);
  }

  onPress({ target }: PointerEvent) {
    this.lastKey = null;
    if (!inBox(target)) this.reached = null;
  }

  onAnyKey({ key }: KeyboardEvent) {
    this.lastKey = key;
    // (nothing has the focus: whoever went somewhere is not there any more)
    if (document.activeElement === document.body) this.reached = null;
  }

  onFocus({ target, relatedTarget }: FocusEvent) {
    if (!(target instanceof Element) || target === this.focused) return; // (the window is in front again)
    this.focused = target;
    if (inBox(target)) return;
    // (a box has closed and gave the focus back: that is not going there. For someone who went to a button that is gone
    // now, the one that got the focus stands in for it.)
    if (inBox(relatedTarget) && this.lastKey !== "Tab") {
      const { reached } = this;
      this.focusByKeys = target === reached || (!!reached && isGone(reached));
      if (this.focusByKeys) this.reached = target;
      this.gotBack = !this.focusByKeys;
      return;
    }
    this.gotBack = false;
    this.focusByKeys = this.lastKey !== null;
    this.reached = this.focusByKeys ? target : null;
  }

  onKey(e: KeyboardEvent) {
    const at = e.target instanceof HTMLElement ? e.target : document.body;
    const pop = this.ui.popped && at.closest(".pop");
    const focus = {
      tag: at.tagName,
      byKeys: !!this.focusByKeys,
      inDialog: !!document.querySelector("dialog[open]"),
      inPopover: !!pop && pop !== at,
      inMenu: !!pop && MENUS.has(pop.id),
      typing: at.matches(TYPED),
    };
    if (isForControl(focus, e.key)) return;
    if (this.gotBack && isPressed(at.tagName, e.key)) e.preventDefault(); // (the browser would press it)
    if (e.key === "Escape" && isField(at.tagName)) return at.blur(); // (and the next one closes what it is in)
    if (this.reader.isOpen && !READING_KEYS.has(e.key)) this.ui.pokeChrome();
    if (e.key === "Escape") {
      if (this.ui.escape()) return;
      if (this.peek) return this.clearPeek();
    }
    if (e.key === "/" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f")) {
      if (this.metas.length || this.lexicon.alone) this.ui.openSearch();
      e.preventDefault();
      return;
    }
    if (this.lexicon.on && this.lexicon.key(e)) return e.preventDefault();
    const plain = !e.ctrlKey && !e.metaKey;
    if (plain && (e.key === "l" || (e.key === "c" && this.reader.isOpen))) {
      this.ui.toggleLightPop(undefined, true);
      e.preventDefault();
      return;
    }
    if (this.lexicon.on) return; // (what else a key does is for a book that is read, or for the shelf)
    if (this.reader.isOpen) {
      if (e.key === "m") {
        this.toggleMagnifier();
        e.preventDefault();
        return;
      }
      if (this.reader.key(e)) e.preventDefault();
      return;
    }
    switch (e.key) {
      case "ArrowRight":
        this.shelf.step(1);
        e.preventDefault();
        break;
      case "ArrowLeft":
        this.shelf.step(-1);
        e.preventDefault();
        break;
      case "ArrowDown":
      case "ArrowUp":
        if (this.shelf.mode === "case") {
          this.shelf.stepRow(e.key === "ArrowDown" ? 1 : -1);
          e.preventDefault();
        }
        break;
      case "Enter":
      case " ":
        this.openSelected();
        e.preventDefault();
        break;
      case "d":
        this.ui.openDetails(this.currentMeta());
        break;
      case "i":
        this.ui.openIndex();
        break;
      case "o":
        if (e.metaKey || e.ctrlKey) {
          e.preventDefault();
          this.pickFiles();
        }
        break;
    }
  }

  /** The candle (kept for scripts and old tests). */
  get candle() {
    return this.lighting.candle;
  }
  lightCandle(minutes: number) {
    this.lighting.lightCandle(minutes);
    this.ui.syncLight();
  }

  /** Does a book lie on the table (yours, or a dictionary by itself), and is not on its way back? */
  get atTable() {
    const { reader, lexicon } = this;
    return (reader.isOpen && reader.phase !== "closing") || (lexicon.alone && !lexicon.leaving);
  }
  /** The reader it lies before. */
  get tableReader(): Reader {
    return this.lexicon.alone ? this.lexicon.reader : this.reader;
  }

  /** Debug/testing: step the simulation by `sec` seconds without waiting for frames. */
  advance(sec: number, step = 1 / 60) {
    const n = Math.max(1, Math.round(sec / step));
    this.stepping = true; // (work that is spread over frames is done at once)
    for (let i = 0; i < n; i++) {
      const dt = sec / n;
      this.clock += dt;
      this.shelf.update(dt);
      this.reader.update(dt, this.clock);
      this.lexicon.update(dt, this.clock);
      this.lighting.update(dt);
      this.palette.update(dt, this.lighting.evening);
    }
    this.stepping = false;
    this.invalidate();
  }

  /** The camera follows zoom and pan while you read. True if it moved. */
  aim() {
    const cam = this.camera;
    const { isOpen, zoom, pan, aside } = this.reader;
    const z = isOpen ? zoom : 1;
    const x = this.cameraBase.x + (isOpen ? pan.x : 0);
    const y = this.cameraBase.y + (isOpen ? pan.y : 0);
    // (moved over for a dictionary: the picture goes, not the book)
    const ax = aside ? aside.x * aside.k : 0;
    const ay = aside ? aside.y * aside.k : 0;
    const off = cam.view?.enabled ? cam.view : null;
    const lies = off ? off.offsetX === -ax && off.offsetY === -ay : !ax && !ay;
    if (cam.zoom === z && cam.position.x === x && cam.position.y === y && lies) return false;
    if (ax || ay) cam.setViewOffset(this.width, this.height, -ax, -ay, this.width, this.height);
    else if (off) cam.clearViewOffset();
    cam.zoom = z;
    cam.position.set(x, y, this.cameraBase.z);
    cam.updateProjectionMatrix();
    this.stage.stale = true;
    return true;
  }

  // ================================================================= loop
  frame(tms: number) {
    requestAnimationFrame((t) => this.frame(t));
    if (document.hidden) return;
    const t = tms / 1000;
    const gap = t - this.lastT;
    const dt = Math.min(0.05, Math.max(0, gap)) * this.timeScale;
    this.lastT = t;
    if (this.lightOnly && gap < 1) this.strain += ((gap > 0.025 ? 1 : 0) - this.strain) * 0.08;
    this.lightOnly = false;
    if (this.strain > 0.5) this.lightRate = 15; // (this device can't draw them faster without working hard all the time)
    this.clock += dt;

    let busy = false;
    if (this.shelf.update(dt)) busy = true;
    if (this.reader.update(dt, this.clock)) busy = true;
    if (this.magnifier.enabled && this.magnifier.update(dt)) busy = true;
    const lightFps = this.lighting.update(dt);
    if (this.palette.update(dt, this.lighting.evening)) busy = true;
    if (this.lighting.candleLit && t - (this.lightUiT || 0) > 0.5) {
      this.lightUiT = t;
      this.ui.syncLight();
    }

    // pending open once the shelf has settled
    if (
      (this.selectionChanged || (this.pending?.id && !this.pending.page)) &&
      !this.reader.isOpen
    ) {
      const e = this.shelf.entries[this.shelf.selected];
      if (e && Math.abs(this.shelf.p - this.shelf.selected) < 0.02 && Math.abs(e.yaw) < 0.04) {
        if (this.selectionChanged) {
          this.selectionChanged = false;
          this.ui.setShelfBook(e.meta);
        }
        if (this.pending?.id === e.meta.id && !this.pending.page) {
          const at = this.pending.at ?? null;
          this.pending = null;
          this.reader.open(e, { at });
        }
      }
    }

    if (this.titles.update(dt, this.shelf.p)) busy = true;
    if (this.peek) this.placePeek();

    const beside = this.lexicon.update(dt, this.clock); // (that alone: your book lies still)
    if (this.aim()) {
      if (this.reader.ink?.typing) this.reader.placeTyping();
      busy = true;
    }
    if (busy) this.stirred = true;
    if (busy || beside) this.dirty = Math.max(this.dirty, 2);
    // a light alone needs only the frames it asks for (flames, leaves and rain 30 a second, or 15 where that is
    // hard work, a lamp none): kinder to the battery during a long sitting
    if (
      lightFps &&
      !busy &&
      !beside &&
      this.dirty === 0 &&
      t - (this.lastRenderT || 0) >= 1 / (lightFps + 1)
    ) {
      this.dirty = 1;
      this.lightOnly = this.stirred = true;
    }
    if (this.dirty > 0) {
      this.lastRenderT = t;
      this.dirty--;
      this.draw();
    }
  }

  /** What there is to see, onto the canvas. */
  draw() {
    const cam = this.camera;
    this.lighting.beforeRender(this.renderer);
    this.lamps.update();
    this.reader.beforeRender(this.renderer, cam);
    this.stage.render(this.renderer, cam);
    // The page's background is drawn here too, so that every pixel leaves this canvas finished. (A clear canvas over the
    // page would have to ask the browser to add light to it, and not every browser does: some cut it off.)
    this.renderer.setClearColor(this.palette.bg, 1);
    const mine = () => this.renderer.render(this.scene, cam);
    if (this.lexicon.on) this.lexicon.draw(this.renderer, mine, this.stirred);
    else mine();
    this.stirred = false;
    this.renderer.setClearColor(0x000000, 0);
    if (this.magnifier.enabled && this.reader.isOpen)
      this.magnifier.render(
        this.renderer,
        this.scene,
        cam,
        this.stage.uniforms.under.value,
        this.reader.model.group.position.z,
      );
  }
}
