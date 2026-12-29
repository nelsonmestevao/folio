// The engine's side of the interface. It decides what is open, how long the bars stay and what is said. All of it is drawn
// by React (app/components/) from the state in events.ts; what comes back from there is in actions.ts. In modules of their
// own: an open book's panel (contents.ts), the tools (tools.ts), the light and the room (lamp.ts), and what the other
// panels show (views.ts).

import { clamp } from "./anim.ts";
import { bindingKind } from "./binding.ts";
import { Contents } from "./contents.ts";
import { Dictionaries } from "./dictionaries.ts";
import { engineState, spots } from "./events.ts";
import type { Menu, PanelMode, Toast } from "./events.ts";
import { inkSettings, MARKER_COLORS } from "./ink.ts";
import type { Tool } from "./ink.ts";
import { leaveField } from "./keys.ts";
import { Lamp } from "./lamp.ts";
import { pageOf } from "./leaves.ts";
import type { App } from "./main.ts";
import type { Flag, FlagBox } from "./markers.ts";
import { spineSize } from "./pictures.ts";
import type { Reader } from "./reader.ts";
import * as store from "./store.ts";
import { Tools } from "./tools.ts";
import type { BookMeta, Outline } from "./types.ts";
import { type BookView, bookView, resumeAt, settingsView, share, shelfView } from "./views.ts";
import type { BookPart, SettingsPart } from "./views.ts";

type Timer = ReturnType<typeof setTimeout>;

/** What the bars say about the open book (Reader.updateBar). */
export type BarState = {
  left: number | null;
  right: number | null;
  first: number;
  pages: number;
  tool: Tool | null;
  bookmarked: boolean;
  canPrev: boolean;
  canNext: boolean;
  undo: boolean;
  redo: boolean;
};

export class UI {
  readonly app: App;
  private body = document.body;
  /** The popover that is open */
  popped: { id: Menu } | null = null;
  // (`declare`: these come later)
  declare barState?: BarState;
  /** The mouse is on the bars */
  declare chromeHover?: boolean;
  declare chromeT?: Timer;
  declare shelfName?: string;
  declare toastT?: Timer;
  /** A file waits for a tap: it came, or something else was said */
  declare taken?: ((yes: boolean) => void) | null;
  /** The book whose details are open, and what came for it since */
  declare details?: {
    meta: BookMeta;
    outline: Outline[];
    marked: number[];
    contents: BookView["contents"];
  };
  /** The shelf whose panel is open */
  declare shelfRow?: { shelfId: string | null; label: string };

  /** The open book's own panel */
  readonly contents: Contents;
  readonly tools: Tools;
  readonly lamp: Lamp;
  readonly dictionaries: Dictionaries;
  /** A dictionary lies there alone */
  consulting = false;
  /** Where the words were picked up: your book, or a dictionary */
  declare pickedIn: Reader;
  private named = 0;
  private settingsPart: SettingsPart = "app";

  constructor(app: App) {
    this.app = app;
    this.contents = new Contents(this);
    this.tools = new Tools(this);
    this.lamp = new Lamp(this);
    this.dictionaries = new Dictionaries(this);
  }

  /** The mouse is on the bars, or gone. */
  holdChrome(held: boolean) {
    this.chromeHover = held;
    if (!held && this.reading) this.pokeChrome(1800);
  }

  get panelMode() {
    return engineState.get().panel;
  }
  set panelMode(panel: PanelMode | null) {
    engineState.set({ panel });
  }

  get reading() {
    return this.body.dataset.mode === "reading";
  }

  // ------------------------------------------------------------------ what opens from a button
  /** Open or close what belongs to a button (components/popover.tsx places it there); opening one closes the others. */
  pop(id: Menu, force?: boolean, byShortcut = false) {
    const show = force ?? this.popped?.id !== id;
    if (!show) {
      if (this.popped?.id === id) this.closePopovers();
      return false;
    }
    this.app.reader?.finishTyping();
    this.dropWords();
    this.app.clearPeek();
    this.popped = { id };
    engineState.set({ menu: id, byShortcut });
    return true;
  }

  /** Close whatever popover is open. True if one was. */
  closePopovers() {
    const chose = this.dictionaries.closeChoice();
    if (!this.popped) return chose;
    this.popped = null;
    engineState.set({ menu: null });
    return true;
  }

  /** Esc: close the last thing opened. True if there was one. */
  escape() {
    if (this.closePopovers()) return true;
    if (!this.panelMode) return false;
    this.closePanel();
    return true;
  }

  // ------------------------------------------------------------------ the panels
  /** Open one. What it shows is put into the state by `syncPanel`. */
  /** Whatever words are picked up, here or in a dictionary, are let go. */
  private dropWords() {
    this.app.reader?.dropPicked();
    if (this.app.lexicon?.on) this.app.lexicon.reader.dropPicked();
  }
  showPanel(panel: PanelMode) {
    this.app.reader?.finishTyping();
    this.dropWords();
    this.app.clearPeek();
    this.closePopovers();
    this.closePanel();
    this.panelMode = panel;
    this.syncPanel();
  }

  closePanel() {
    const was = this.panelMode;
    leaveField(); // (a name being typed is kept)
    this.panelMode = null;
    if (was === "book") this.syncFinder();
    if (was === "dictionaries") this.dictionaries.shut();
  }

  /** What holds for every book, and how things are done. */
  openSettings(part: SettingsPart = "app") {
    this.settingsPart = part;
    if (this.panelMode === "settings") this.syncPanel();
    else this.showPanel("settings");
  }

  /** Something that a panel shows may have changed. */
  syncPanel() {
    if (this.popped?.id === "goto") this.syncGoto();
    const { app, details, shelfRow } = this;
    switch (this.panelMode) {
      case "index":
        return this.syncBooks();
      case "details": {
        const { meta, outline, marked, contents } = details!;
        // (someone took it off the shelf)
        if (!app.metas.includes(meta) && app.reader.meta !== meta) return this.closePanel();
        return engineState.set({
          details: bookView(app, meta, outline, marked, contents),
        });
      }
      case "book":
        return this.contents.sync();
      case "settings":
        return engineState.set({ settings: settingsView(app, this.settingsPart) });
      case "shelf":
        return engineState.set({ shelf: shelfView(app, shelfRow!.shelfId, shelfRow!.label) });
    }
  }

  /** Every book. */
  openIndex() {
    engineState.set({ searched: 0 }); // (whoever wants to search says so after this)
    this.showPanel("index");
  }

  /** What the list shows, in the shelf's order. */
  private syncBooks() {
    const { app } = this;
    engineState.set({
      here: app.currentMeta()?.id ?? null,
      books: app.sortedMetas().map((m) => ({
        id: m.id,
        title: m.title,
        author: m.author || "",
        shelf: m.shelfName ?? null,
        read: share(m),
        canEdit: !!m.canEdit,
        spine: { ...spineSize(app, m), cloth: m.look.cloth, kind: bindingKind(m.look) },
      })),
    });
  }

  /** One of your shelves, or the books that stand on none yet. */
  openShelfPanel(row: { shelfId: string | null; label: string } | undefined) {
    if (!row) return;
    this.shelfRow = row;
    this.showPanel("shelf");
  }

  /** One book. */
  openDetails(meta: BookMeta | null) {
    if (!meta) return;
    this.details = { meta, outline: meta.outline ?? [], marked: [], contents: "loading" };
    this.showPanel("details");
    void this.loadDetails();
  }

  /** What is in the book, and where you wrote in it. */
  private async loadDetails() {
    const { reader } = this.app;
    const its = this.details!;
    const { meta } = its;
    // (an open book has them in a panel of their own; they come when it is closed)
    if (reader.isOpen && reader.meta.id === meta.id) return;
    const [outline, marks, bookmarks] = await Promise.allSettled([
      meta.outline ?? store.getOutline(meta.id),
      store.getMarks(meta.id),
      meta.bookmarkCount && !meta.bookmarks ? store.loadBookmarks(meta) : undefined,
    ]);
    if (this.details !== its || this.panelMode !== "details") return;
    if (outline.status === "fulfilled") its.outline = outline.value;
    if (marks.status === "fulfilled")
      its.marked = [...marks.value.keys()]
        .filter((p) => marks.value.get(p)!.length)
        .sort((a, b) => a - b);
    its.contents = [outline, marks, bookmarks].some((result) => result.status === "rejected")
      ? "failed"
      : "ready";
    this.syncPanel();
  }

  /** The book is back on the shelf. Its details may still be open. */
  onClosed() {
    if (this.panelMode !== "details") return;
    this.syncPanel();
    if (this.panelMode === "details") void this.loadDetails();
  }

  /** The open book's own: its contents, its pages, your notes. */
  openBook(part: BookPart | null = null, finding = false) {
    this.closePopovers();
    this.closePanel();
    this.app.reader.finishTyping();
    this.app.reader.dropLine();
    this.panelMode = "book";
    this.contents.start(part, finding);
    this.syncFinder();
  }

  /** The loupe: through the open book, or on the shelf through all of them. */
  openSearch(words: string | null = null) {
    const reads = this.app.reader.isOpen || this.consulting;
    const here = reads ? "book" : "index";
    if (this.panelMode !== here) {
      if (reads) this.openBook(null, true);
      else this.openIndex();
    }
    if (words != null) this.contents.search(words);
    engineState.set({ searched: engineState.get().searched + 1 });
  }

  /** More of the open book has been read. */
  onText() {
    this.contents.onText();
  }
  syncFinder() {
    this.contents.syncFinder();
  }

  // ------------------------------------------------------------------ the bar
  setShelfBook(meta: BookMeta | null) {
    engineState.set({ shelfBook: meta ? { id: meta.id, at: resumeAt(meta) } : null });
  }

  setShelfName(name: string | null, emptyRow: boolean) {
    if (emptyRow) this.setShelfBook(null);
    this.shelfName = name || "";
    this.syncName();
  }

  syncName() {
    const { reading } = this;
    const m = reading && !this.consulting ? this.app.reader.meta : null;
    const open = this.consulting ? this.app.lexicon.at?.dict.label : m?.title;
    engineState.set({ name: (reading ? open : this.shelfName) || "", bookId: m?.id ?? null });
    this.syncFinder();
  }

  /** (Once they were counted: before that, and without an answer, it is not known.) */
  setCount(count: number) {
    engineState.set({ count });
  }

  setTheme(theme: string) {
    this.body.dataset.theme = theme;
    this.lamp.sync();
  }

  // ------------------------------------------------------------------ the bars over an open book
  // They fade after a few seconds of reading, at once when you turn a page or begin to write. Back they come for a tap in
  // the middle of the page, a touch at the top or bottom edge, the mouse near either, or a key. With a tool in hand, its
  // tip stays in view at the foot of the page; a tap on it brings back the tray.
  setReading(on: boolean) {
    this.body.dataset.mode = on ? "reading" : "shelf";
    engineState.set({ mode: on ? "reading" : "shelf", pages: [] });
    // (the open book's words are beside it: page-text.tsx)
    const { canvas, reader } = this.app;
    const name = this.consulting ? this.app.lexicon.at?.dict.label : reader.meta?.title;
    canvas.setAttribute("aria-label", on ? `The open book: ${name}` : "Bookshelf");
    if (!on) {
      this.setShelfBook(this.app.currentMeta());
      this.chromeHover = false; // (the tray goes, and can't say that the mouse left it)
      delete this.body.dataset.tool;
      if (this.panelMode === "book") this.closePanel();
    }
    this.closePopovers();
    this.syncName();
    this.syncPanel();
    this.pokeChrome();
  }

  /** A dictionary lies there by itself, or is put away again: the bar is as over a book, without what is only for yours. */
  setConsulting(on: boolean) {
    this.consulting = on;
    engineState.set({ consulting: on });
    this.setReading(on);
  }

  setChrome(shown: boolean) {
    if (shown) delete this.body.dataset.chrome;
    else this.body.dataset.chrome = "hidden";
  }

  get chromeHidden() {
    return this.body.dataset.chrome === "hidden";
  }

  /** Show the bars, and let them fade after `ms` of quiet. */
  pokeChrome(ms = 3200) {
    if (engineState.get().typing) return;
    this.setChrome(true);
    clearTimeout(this.chromeT);
    if (this.reading) this.chromeT = setTimeout(() => this.restChrome(), ms);
  }

  /** Let the bars fade now, unless something holds them. */
  restChrome() {
    clearTimeout(this.chromeT);
    if (!this.reading) return this.setChrome(true);
    if (this.chromeHeld()) this.chromeT = setTimeout(() => this.restChrome(), 1200);
    else this.setChrome(false);
  }

  toggleChrome() {
    if (this.chromeHidden) this.pokeChrome();
    else if (!this.chromeHeld()) {
      clearTimeout(this.chromeT);
      this.setChrome(false);
    }
  }

  chromeHeld() {
    const r = this.consulting ? this.app.lexicon.reader : this.app.reader;
    return !!(
      this.panelMode ||
      this.chromeHover ||
      this.popped ||
      !r ||
      !r.isOpen ||
      r.phase !== "reading"
    );
  }

  /** A stroke begins: everything makes room. */
  writing() {
    this.closePopovers();
    clearTimeout(this.chromeT);
    this.setChrome(false);
  }

  updateReaderBar(s: BarState) {
    this.barState = s;
    const { left, right, tool, bookmarked, canPrev, canNext, undo, redo } = s;
    const name = (n: number | null) => (n ? this.app.reader.pageName(n) : "");
    if (tool) this.body.dataset.tool = tool;
    else delete this.body.dataset.tool;
    this.tools?.took(tool); // (not while the interface is being made)
    engineState.set({
      bookmarked,
      tray: {
        ...engineState.get().tray,
        left: name(left ?? right),
        right: left && right ? name(right) : null,
        canPrev,
        canNext,
        undo,
        redo,
        tool,
      },
    });
    if (this.popped?.id === "goto") this.syncGoto();
  }

  /** After a jump: `page` is where you were reading, to go back to (null: you are there). */
  setFinger(page: string | null) {
    engineState.set({ tray: { ...engineState.get().tray, back: page } });
  }

  setMagnifier(on: boolean) {
    engineState.set({ tray: { ...engineState.get().tray, magnifier: on } });
  }

  toggleLightPop(force?: boolean, byShortcut = false) {
    this.lamp.toggle(force, byShortcut);
  }
  syncLight() {
    this.lamp.syncLight();
  }

  toggleInkPop(force?: boolean, tool?: Tool) {
    this.tools.toggleSettings(force, tool);
  }

  toggleGoto(force?: boolean) {
    this.syncGoto();
    this.pop("goto", force);
  }

  private syncGoto() {
    const s = this.barState;
    if (!s) return;
    const { first, pages } = s;
    const { meta, d } = this.app.reader;
    engineState.set({
      goto: {
        at: s.right || s.left || 1,
        first,
        pages,
        plain: this.app.reader.nums?.plain ?? true,
        last: this.app.reader.pageName(meta.rtl ? first : pages),
        loaded: !!this.app.reader.doc,
        shape: d.Wp / d.Hp,
        flags: (meta.bookmarks || []).map((k) => pageOf(d.from, pages, k)),
        named: this.named,
      },
    });
  }

  /** The pages are called something else. */
  renamed() {
    this.named++;
    this.syncGoto();
  }

  // ------------------------------------------------------------------ words picked up, and a raised flag
  /** What can be done with them, beside them. */
  showPicked(reader: Reader = this.app.reader) {
    this.closePopovers();
    this.pickedIn = reader;
    this.app.clearPeek();
    // (on a phone a message would lie over the bar)
    const { on, action, done } = engineState.get().toast;
    if (on && !action && done === null) this.hideToast();
    const { lexicon } = this.app;
    const word = reader.pickedWord();
    const mine = reader === this.app.reader;
    if (mine && word && lexicon.chosen.length)
      lexicon.warm(word, reader.pickedAround()).catch(() => {}); // (it is only sooner there)
    const { name, ui: colour } = inkSettings.markerColor("yellow");
    const line = inkSettings.underColor();
    spots.set({ picked: reader.pickedBox() });
    engineState.set({
      picked: {
        first: reader.picked?.waits === "tap",
        paper: inkSettings.paperColor().rgb,
        marker: { name: name.toLowerCase(), colour },
        line: { name: line.name.toLowerCase(), colour: line.ui },
        word: mine && lexicon.knows(word),
        lacks: !mine && !!word && !lexicon.leads(word),
        alone: !mine && lexicon.alone,
      },
    });
  }

  /** The word under a finger at (x, y), over it; null: the finger is gone. */
  showCovered(word: string | null, x = 0, y = 0) {
    const r = 34; // (px round the finger that it hides)
    if (word) spots.set({ covered: { l: x - r, r: x + r, t: y - r, b: y + r } });
    engineState.set({ covered: word });
  }

  hidePicked() {
    this.dictionaries.closeChoice();
    engineState.set({ picked: null });
  }

  /** A line under words, with what can be done to it. */
  showLine() {
    this.app.clearPeek();
    const { reader } = this.app;
    if (!reader.lined) return;
    const { c } = reader.lined.line;
    spots.set({ line: reader.linedBox() });
    const colour = MARKER_COLORS.find((x) => String(x.rgb) === String(c))?.id ?? null;
    engineState.set({ line: { colour, rgb: c } });
  }
  hideLine() {
    engineState.set({ line: null });
  }
  placeLine() {
    if (engineState.get().line) spots.set({ line: this.app.reader.linedBox() });
  }

  /** They have moved. */
  placePicked() {
    if (engineState.get().picked) spots.set({ picked: this.pickedIn.pickedBox() });
  }

  copyPicked() {
    const r = this.pickedIn;
    void this.copy(r.pickedText()).then((ok) => ok && r.dropPicked());
  }

  async copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      this.toast("Copied", 1200);
      return true;
    } catch {
      this.toast("Could not copy", 2400);
      return false;
    }
  }

  showFlagTip({ key, name, label }: Flag) {
    spots.set({ flag: null });
    engineState.set({ flag: { key, name, label } });
  }

  hideFlagTip() {
    engineState.set({ flag: null });
  }

  placeFlagTip(flag: FlagBox) {
    spots.set({ flag });
  }

  // ------------------------------------------------------------------ messages
  /** A few words at the foot of the screen; `done` (0 … 1): how far along something is. */
  toast(msg: string, ms = 2200, done: number | null = null, action: Toast["action"] = null) {
    this.taken?.(false);
    const share = done == null ? null : clamp(done, 0, 1);
    engineState.set({ toast: { on: true, text: msg, done: share, action } });
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => this.hideToast(), ms);
  }

  /** Say what signing in is good for, with the way there. */
  askSignIn(why: string) {
    this.toast(why, 9000, null, "sign-in");
  }

  /** (The words stay while it fades.) */
  hideToast() {
    clearTimeout(this.toastT);
    this.taken?.(false);
    engineState.set({ toast: { ...engineState.get().toast, on: false, action: null } });
  }

  /** A file that is ready and waits for a tap. → true once it's tapped, false if something else was said since. */
  offer(name: string) {
    this.toast(name, 300000, null, "save");
    return new Promise<boolean>((done) => {
      this.taken = (yes) => {
        this.taken = null;
        done(yes);
        if (yes) this.hideToast();
      };
    });
  }

  nudge(which: "start" | "end") {
    this.toast(which === "end" ? "The end" : "Front cover", 1400);
  }
}
