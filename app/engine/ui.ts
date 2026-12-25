// The engine's side of the interface. It decides what is open, how long the bars stay and what is said, and tells the rest
// through the state in events.ts: the bar, its menus, the list of books, uploads and messages are React (app/components/).
// Still its own, in HTML: the tray under an open book, and in modules of their own the light and the room (ui-room.ts), the
// tools (ui-ink.ts), a book's, a shelf's and the settings' panels (ui-panel.ts), and an open book's search, contents and
// notes (ui-book.ts). Pictures: ui-pictures.ts.

import { clamp } from "./anim.ts";
import { act, engineState } from "./events.ts";
import type { Menu, PanelMode, Toast } from "./events.ts";
import { ICON, nameIt, setIcon } from "./icons.ts";
import type { IconName } from "./icons.ts";
import { pageOf } from "./leaves.ts";
import type { App } from "./main.ts";
import type { Flag, FlagBox } from "./markers.ts";
import { placeBeside } from "./place.ts";
import { BookUI } from "./ui-book.ts";
import { $, esc, fill, typing } from "./ui-common.ts";
import { InkUI } from "./ui-ink.ts";
import { PanelUI } from "./ui-panel.ts";
import type { BarState, Timer, UIPart } from "./ui-part.ts";
import { RoomUI } from "./ui-room.ts";

// what opens from a button and is an element of the engine's own, and that button. (React draws and places the others.)
const POPS: Partial<Record<Menu, string>> = {
  "light-pop": "light-btn",
  goto: "rb-pages",
  "ink-pop": "",
};

/** All its parts in one: their methods are joined on at the end of this file, and `UIPart` has the data they share. */
/* oxlint-disable typescript/no-unsafe-declaration-merging */
export interface UI extends UIPart, RoomUI, InkUI, PanelUI, BookUI {}
export class UI {
  // (`declare`: these come later)
  declare barState?: BarState;
  /** The mouse is on the bars */
  declare chromeHover?: boolean;
  declare chromeT?: Timer;
  declare shelfName?: string;
  declare flagTipGo?: (() => void) | null;
  declare toastT?: Timer;
  /** A file waits for a tap: it came, or something else was said */
  declare taken?: ((yes: boolean) => void) | null;

  constructor(app: App) {
    this.app = app;
    this.body = document.body;
    this.panel = $("panel");
    this.panelBody = $("panel-body");
    this.popped = null; // the popover that is open: { id, by }
    for (const el of document.querySelectorAll<HTMLElement>("[data-i]"))
      setIcon(el, el.dataset.i as IconName, el.dataset.n); // (named in mount.ts)
    this.bind();
    this.initRoom();
    this.initInk();
    this.initPanel();
    this.initBook();
  }

  bind() {
    const r = () => this.app.reader;
    const on = (id: string, fn: () => void) => $(id).addEventListener("click", fn);
    on("rb-prev", () => r().prev());
    on("rb-next", () => r().next());
    on("rb-back", () => r().returnToFinger());
    on("rb-undo", () => r().undo());
    on("rb-redo", () => r().undo(true));
    on("rb-mag", () => this.app.toggleMagnifier());
    on("rb-pages", () => this.toggleGoto());
    on("flag-tip", () => this.flagTipGo && this.flagTipGo());

    // to a page: slide, or type its number
    const range = $<HTMLInputElement>("goto-range");
    const num = $<HTMLInputElement>("goto-num");
    const go = () => {
      this.toggleGoto(false);
      r().goToPage(+range.value);
    };
    range.addEventListener("input", () => {
      num.value = r().pageName(+range.value);
      fill(range);
    });
    num.addEventListener("input", () => {
      const p = num.value.trim() && r().nums!.page(num.value, +range.value);
      if (!p) return;
      range.value = String(p);
      fill(range);
    });
    // a tap on the number empties it for a new one (the old one stays in grey, and comes back if none is typed)
    num.addEventListener("focus", () => {
      num.placeholder = num.value;
      num.value = "";
    });
    num.addEventListener("blur", () => (num.value ||= num.placeholder));
    // what is printed on this page, where Folio couldn't tell: from here on the pages are called by that
    const own = $<HTMLInputElement>("goto-own");
    typing(own);
    own.addEventListener("change", () => {
      const v = parseInt(own.value, 10);
      r().numberPage(+range.value, Number.isFinite(v) ? v : null);
      this.syncGoto();
    });
    range.addEventListener("change", go);
    typing(num, go);
    range.addEventListener("keydown", (e) => e.key !== "Escape" && e.stopPropagation());

    // the bars stay while the mouse is on them, or a finger holds a button (top-bar.tsx does the same for the bar)
    const tray = $("tray");
    tray.addEventListener("pointerdown", () => act().touchBar());
    tray.addEventListener("pointerover", (e) => e.pointerType === "mouse" && act().holdBar(true));
    tray.addEventListener("pointerleave", () => act().holdBar(false));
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
  /** Open or close a popover beside the button it belongs to; opening one closes the others. */
  pop(id: Menu, force?: boolean, by = POPS[id]) {
    const show = force ?? this.popped?.id !== id;
    if (!show) {
      if (this.popped?.id === id) this.closePopovers();
      return false;
    }
    this.closePopovers();
    this.popped = { id, by: by || null };
    if (id in POPS) $(id).hidden = false;
    this.expanded(by, true);
    engineState.set({ menu: id });
    return true;
  }

  /** (The buttons in the bar are React's, and know it from the state.) */
  private expanded(by: string | null | undefined, open: boolean) {
    if (by?.startsWith("rb-")) $(by)?.setAttribute("aria-expanded", String(open));
  }

  /** Stand it by its button: under one in the bar, over one in the tray. (Once its content is there.) */
  placePop() {
    if (!this.popped?.by || !(this.popped.id in POPS)) return;
    const el = $(this.popped.id);
    const { left, top, bottom } = placeBeside(
      $(this.popped.by).getBoundingClientRect(),
      el.offsetWidth,
      { width: window.innerWidth, height: window.innerHeight },
      $("tray").getBoundingClientRect().top,
      this.popped.id === "ink-pop" ? 26 : 10,
    );
    el.style.left = `${left}px`;
    el.style.top = top == null ? "auto" : `${top}px`;
    el.style.bottom = bottom == null ? "auto" : `${bottom}px`;
    el.style.setProperty("--from", bottom == null ? "-8px" : "8px");
  }

  /** Close whatever popover is open. True if one was. */
  closePopovers() {
    if (!this.popped) return false;
    const { id, by } = this.popped;
    this.popped = null;
    if (id in POPS) $(id).hidden = true;
    this.expanded(by, false);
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

  // ------------------------------------------------------------------ the bar
  /** In a bookcase, the name of the shelf you are at stands in the bar. */
  setShelfName(name: string | null) {
    this.shelfName = name || "";
    this.syncName();
  }

  syncName() {
    const { reading } = this;
    const m = reading ? this.app.reader.meta : null;
    engineState.set({ name: (reading ? m?.title : this.shelfName) || "", bookId: m?.id ?? null });
    this.syncFinder();
  }

  /** (Once they were counted: before that, and without an answer, it is not known.) */
  setCount(count: number) {
    engineState.set({ count });
  }

  setTheme(theme: string) {
    this.body.dataset.theme = theme;
    this.syncRoom();
  }

  // ------------------------------------------------------------------ the bars over an open book
  // They fade after a few seconds of reading, at once when you turn a page or begin to write. Back they come for a tap in
  // the middle of the page, a touch at the top or bottom edge, the mouse near either, or a key. With a tool in hand, its
  // tip stays in view at the foot of the page; a tap on it brings back the tray.
  setReading(on: boolean) {
    this.body.dataset.mode = on ? "reading" : "shelf";
    engineState.set({ mode: on ? "reading" : "shelf" });
    if (!on) delete this.body.dataset.tool;
    this.closePopovers();
    $("tray").hidden = !on;
    this.syncName();
    this.pokeChrome();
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
    const r = this.app.reader;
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
    const { left, right } = s;
    const name = (n: number | null) => (n ? this.app.reader.pageName(n) : "");
    $("rb-left").textContent = name(left ?? right);
    $("rb-right").textContent = left && right ? name(right) : "";
    $("rb-pages").querySelector<HTMLElement>("i")!.hidden = !(left && right);
    engineState.set({ bookmarked: s.bookmarked });
    $<HTMLButtonElement>("rb-prev").disabled = !s.canPrev;
    $<HTMLButtonElement>("rb-next").disabled = !s.canNext;
    $<HTMLButtonElement>("rb-undo").disabled = !s.undo;
    // (they come as a pair: were one alone, undoing would shift the other under your finger)
    $("rb-redo").hidden = !s.undo && !s.redo;
    $<HTMLButtonElement>("rb-redo").disabled = !s.redo;
    this.syncTools(s.tool);
    if (this.popped && this.popped.id === "goto") this.syncGoto();
  }

  /** After a jump: `page` is where you were reading, to go back to (null: you are there). */
  setFinger(page: string | null) {
    const b = $("rb-back");
    b.hidden = page == null;
    if (page == null) return;
    b.innerHTML = `${ICON.open}<span>${esc(page)}</span>`;
    nameIt(b, `Back to page ${page}, where you were reading`);
  }

  setMagnifier(on: boolean) {
    $("rb-mag").setAttribute("aria-pressed", String(on));
  }

  toggleGoto(force?: boolean) {
    if (!this.pop("goto", force)) return;
    this.syncGoto();
    this.placePop();
  }

  syncGoto() {
    const s = this.barState;
    if (!s) return;
    const at = s.right || s.left || 1;
    const num = $<HTMLInputElement>("goto-num");
    const name = (n: number) => this.app.reader.pageName(n);
    $<HTMLInputElement>("goto-range").min = String(s.first);
    $<HTMLInputElement>("goto-range").max = String(s.pages);
    $<HTMLInputElement>("goto-range").value = String(at);
    if (document.activeElement === num)
      num.placeholder = name(at); // (a number is being typed)
    else num.value = name(at);
    fill($<HTMLInputElement>("goto-range"));
    $("goto-of").textContent = `/ ${name(this.app.reader.meta.rtl ? s.first : s.pages)}`;
    if (document.activeElement !== $("goto-own"))
      $<HTMLInputElement>("goto-own").value = /^\(/.test(name(at)) ? "" : name(at);
    const flags = (this.app.reader.meta && this.app.reader.meta.bookmarks) || [];
    const { from } = this.app.reader.d;
    $("goto-flags").innerHTML = flags
      .map(
        (k) =>
          `<i style="left:${((100 * (pageOf(from, s.pages, k) - s.first)) / Math.max(1, s.pages - s.first)).toFixed(2)}%"></i>`,
      )
      .join("");
  }

  // ------------------------------------------------------------------ a raised flag's label
  showFlagTip(flag: Flag, go: () => void) {
    const t = $("flag-tip");
    t.innerHTML = `${flag.name ? `${esc(flag.name)}<span class="n">${esc(flag.label)}</span>` : esc(flag.label)}${ICON.right}`;
    nameIt(t, `Go to page ${flag.label}`);
    this.flagTipGo = go;
    t.hidden = false;
    t.classList.remove("on");
  }

  hideFlagTip() {
    $("flag-tip").hidden = true;
    this.flagTipGo = null;
  }

  /** Beside the flag: to its right, or its left near the screen's edge. */
  placeFlagTip(box: FlagBox) {
    const t = $("flag-tip");
    if (t.hidden) return;
    const w = t.offsetWidth;
    const x = box.r + 10 + w < window.innerWidth - 8 ? box.r + 10 : box.l - 10 - w;
    t.style.transform = `translate(${Math.round(x)}px, ${Math.round(clamp(box.t - 4, 8, window.innerHeight - 60))}px)`;
    t.classList.add("on");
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

for (const part of [RoomUI, InkUI, PanelUI, BookUI]) {
  const props = Object.getOwnPropertyDescriptors(part.prototype);
  delete (props as { constructor?: PropertyDescriptor }).constructor; // (each class keeps its own)
  Object.defineProperties(UI.prototype, props);
}
