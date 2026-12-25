// The interface over the room: the bar, the tray under an open book, what opens from them, and messages. Its parts: light and room (ui-room.ts), arranging and adding (ui-shelf.ts), the tools (ui-ink.ts), the
// panel with every book, one book, a shelf or the settings (ui-panel.ts), an open book's search, contents and notes
// (ui-book.ts). Its pictures: ui-pictures.ts.

import { clamp } from "./anim.ts";
import { ICON, nameIt, setIcon } from "./icons.ts";
import type { IconName } from "./icons.ts";
import { pageOf } from "./leaves.ts";
import type { App } from "./main.ts";
import type { Flag, FlagBox } from "./markers.ts";
import { BookUI } from "./ui-book.ts";
import { $, esc, fill, typing } from "./ui-common.ts";
import { InkUI } from "./ui-ink.ts";
import { PanelUI } from "./ui-panel.ts";
import type { BarState, Timer, UIPart } from "./ui-part.ts";
import { RoomUI } from "./ui-room.ts";
import { ShelfUI } from "./ui-shelf.ts";

// what opens from a button, and that button
const POPS: Record<string, string | null> = {
  "add-menu": "add-btn",
  "arrange-pop": "sort-btn",
  "light-pop": "light-btn",
  goto: "rb-pages",
  "ink-pop": null,
};

/** All its parts in one: their methods are joined on at the end of this file, and `UIPart` has the data they share. */
/* oxlint-disable typescript/no-unsafe-declaration-merging */
export interface UI extends UIPart, ShelfUI, RoomUI, InkUI, PanelUI, BookUI {}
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
    this.panelMode = null;
    this.popped = null; // the popover that is open: { id, by }
    for (const el of document.querySelectorAll<HTMLElement>("[data-i]"))
      setIcon(el, el.dataset.i as IconName, el.dataset.n); // (named in mount.ts)
    this.bind();
    this.initShelf();
    this.initRoom();
    this.initInk();
    this.initPanel();
    this.initBook();
  }

  bind() {
    const r = () => this.app.reader;
    const on = (id: string, fn: () => void) => $(id).addEventListener("click", fn);
    on("rb-close", () => r().close());
    on("rb-prev", () => r().prev());
    on("rb-next", () => r().next());
    on("rb-bookmark", () => r().toggleBookmark());
    on("rb-back", () => r().returnToFinger());
    on("rb-undo", () => r().undo());
    on("rb-redo", () => r().undo(true));
    on("rb-mag", () => this.app.toggleMagnifier());
    on("rb-pages", () => this.toggleGoto());
    on("bar-name", () => {
      if (this.app.reader.isOpen) this.openBook();
      else this.openShelfPanel(this.app.shelf.rows[this.app.shelf.r]);
    });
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

    // the bars stay while the mouse is on them, or a finger holds a button
    for (const el of [$("bar"), $("tray")]) {
      el.addEventListener("pointerdown", () => this.reading && this.pokeChrome());
      el.addEventListener("pointerover", (e) => {
        if (e.pointerType === "mouse") this.chromeHover = true;
      });
      el.addEventListener("pointerleave", () => {
        this.chromeHover = false;
        if (this.reading) this.pokeChrome(1800);
      });
    }
  }

  get reading() {
    return this.body.dataset.mode === "reading";
  }

  // ------------------------------------------------------------------ what opens from a button
  /** Open or close a popover beside the button it belongs to; opening one closes the others. */
  pop(id: string, force?: boolean, by = POPS[id]) {
    const el = $(id);
    const show = force ?? el.hidden;
    for (const k in POPS) if (!show ? k === id : k !== id) this.shut(k);
    if (!show) return false;
    el.hidden = false;
    this.popped = { id, by };
    if ($(by!)) $(by!).setAttribute("aria-expanded", "true"); // (without a button there is no such id)
    return true;
  }

  shut(id: string) {
    const el = $(id);
    if (el.hidden) return;
    el.hidden = true;
    const by = this.popped && this.popped.id === id ? this.popped.by : POPS[id];
    if ($(by!)) $(by!).setAttribute("aria-expanded", "false");
    if (this.popped && this.popped.id === id) this.popped = null;
  }

  /** Stand it by its button: under one in the bar, over one in the tray. (Once its content is there.) */
  placePop() {
    if (!this.popped) return;
    const el = $(this.popped.id);
    const b = $(this.popped.by!).getBoundingClientRect();
    const W = window.innerWidth;
    const H = window.innerHeight;
    const w = el.offsetWidth;
    const top = b.top < H / 2;
    const x = !top ? b.left + b.width / 2 - w / 2 : b.left < W / 2 ? b.left - 4 : b.right - w + 4;
    el.style.left = `${Math.round(clamp(x, 10, Math.max(10, W - w - 10)))}px`;
    el.style.top = top ? `${Math.round(b.bottom + 9)}px` : "auto";
    el.style.bottom = top
      ? "auto"
      : `${Math.round(H - $("tray").getBoundingClientRect().top + (this.popped.id === "ink-pop" ? 26 : 10))}px`;
    el.style.setProperty("--from", top ? "-8px" : "8px");
  }

  /** Close whatever popover is open. True if one was. */
  closePopovers() {
    const was = !!this.popped;
    for (const k in POPS) this.shut(k);
    return was;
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
    const m = this.reading && this.app.reader.meta;
    const name = m ? m.title : this.reading ? "" : this.shelfName;
    $("bar-name").textContent = name || "";
    $("bar-name").hidden = !name;
    this.syncFinder();
    nameIt($("now-btn"), this.reading ? "Contents and notes" : "All books");
    nameIt($("find-btn"), this.reading ? "Search in this book" : "Search your books");
  }

  setCount(n: number) {
    $("empty").hidden = n > 0;
    for (const id of ["details-btn", "now-btn", "find-btn", "sort-btn"])
      $<HTMLButtonElement>(id).disabled = n === 0;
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
    $("rb-bookmark").setAttribute("aria-pressed", String(s.bookmarked));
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
  toast(msg: string, ms = 2200, done: number | null = null) {
    const t = $("toast");
    this.taken && this.taken(false);
    t.firstElementChild!.textContent = msg;
    t.style.setProperty("--p", done == null ? "0" : clamp(done, 0, 1).toFixed(3));
    t.classList.add("on");
    clearTimeout(this.toastT);
    this.toastT = setTimeout(() => this.hideToast(), ms);
  }

  /** Say what signing in is good for, with the way there. It leads back to the open book. */
  askSignIn(why: string) {
    const { reader } = this.app;
    const here = reader.isOpen
      ? `/?${new URLSearchParams({ book: reader.meta.id })}`
      : location.pathname;
    this.toast(why, 9000);
    const t = $("toast");
    const a = document.createElement("a");
    a.className = "btn";
    a.href = `/auth/user/google?${new URLSearchParams({ return_to: here })}`;
    a.textContent = "Sign in";
    t.append(a);
    t.classList.add("offer");
    this.taken = () => {
      this.taken = null;
      a.remove();
      t.classList.remove("offer");
    };
  }

  hideToast() {
    clearTimeout(this.toastT);
    this.taken && this.taken(false);
    $("toast").classList.remove("on");
  }

  /** A file that is ready and waits for a tap. → true once it's tapped, false if something else was said since. */
  offer(name: string) {
    this.toast(name, 300000);
    const t = $("toast");
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn";
    b.textContent = "Save";
    t.append(b);
    t.classList.add("offer");
    return new Promise<boolean>((done) => {
      this.taken = (yes) => {
        this.taken = null;
        b.remove();
        t.classList.remove("offer");
        done(yes);
        if (yes) this.hideToast();
      };
      b.addEventListener("click", () => this.taken && this.taken(true));
    });
  }

  nudge(which: "start" | "end") {
    this.toast(which === "end" ? "The end" : "Front cover", 1400);
  }
}

for (const part of [ShelfUI, RoomUI, InkUI, PanelUI, BookUI]) {
  const props = Object.getOwnPropertyDescriptors(part.prototype);
  delete (props as { constructor?: PropertyDescriptor }).constructor; // (each class keeps its own)
  Object.defineProperties(UI.prototype, props);
}
