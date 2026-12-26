// The typewriter on the open book: a note begun in the margin or on a post-it, changed, moved, folded and put away. The
// words are typed in components/typed-note.tsx, and show on the page as they come. Mixed into Reader (reader.ts).

import { clamp } from "./anim.ts";
import { engineState, spots } from "./events.ts";
import type { PageHit } from "./gestures.ts";
import { type InkLayer, inkSettings, MARKER_COLORS, TYPE_COLORS } from "./ink.ts";
import { fitNote, whiteAt, writeOnPage } from "./note-space.ts";
import { type NoteStyle, toggleStyle } from "./note-text.ts";
import type { ReaderPart } from "./reader-part.ts";
import {
  type Anchor,
  anchorOf,
  begun,
  boxOf,
  caretLine,
  fieldOf,
  isTyped,
  type Line,
  lineLeft,
  lineWidth,
  MOST,
  postIt,
  resizePostIt,
  settled,
  SIZE,
  type TypedNote,
  wholePage,
  withWords,
} from "./typed.ts";
import type { Rgb } from "./types.ts";

const PLACEMENT = "Tab finds blank space. Use the arrows to move and Enter to type.";
const CLOSE_BY = 0.012; // of the page's width: a finger this far beside a note still takes it

const idOf = (all: { id: string; rgb: Rgb }[], rgb: Rgb | undefined) =>
  all.find((c) => String(c.rgb) === String(rgb))?.id ?? null;

// (its data and the other parts' methods: `Reader` joins them all. Only the methods here are, so nothing is a field)
/* oxlint-disable typescript/no-unsafe-declaration-merging, typescript/no-empty-object-type */
export interface Typing extends ReaderPart {}
export class Typing {
  /** The note in the list that was asked for: it opens once its page lies there */
  declare toOpen: { page: number; note: TypedNote } | null;
  /** The open note is held by its handle, this far from its corner (px) */
  declare held: { dx: number; dy: number; resize: boolean } | null;

  /** The typewriter's letters have come. */
  redrawTyped() {
    for (const [page, strokes] of this.ink.marks)
      if (strokes.some(isTyped)) this.ink.invalidate(page);
  }

  declare aim: { page: number; u: number; v: number; waiting?: "point" | "tap" } | null;
  declare beforeNote: { zoom: number; x: number; y: number } | null;
  declare lastNote: TypedNote | null;
  /** The deletion that the toast offers to undo, as it lies on the undo stack */
  declare deleted: InkLayer["undoStack"][number] | null;

  /** Lines, illustrations and other notes all take up space. */
  printOf(page: number) {
    const areas = this.pages.get(page)?.print;
    const lines = this.text?.words(page)?.lines;
    if (!areas) return null;
    const notes = (this.ink.marks.get(page) ?? [])
      .filter(isTyped)
      .filter((n) => n !== this.ink.typing?.was);
    return [...areas, ...(lines ?? []), ...notes.map((n) => boxOf(n, this.ink.aspect))];
  }

  written(page: number, s: TypedNote, text: string) {
    const { aspect } = this.ink;
    return s.paper
      ? withWords(s, text, wholePage(aspect), aspect)
      : writeOnPage(this.printOf(page), s, text, aspect);
  }

  noteUnder(hit: PageHit | null, near = 0) {
    return hit && this.ink.noteAt(hit.page, hit.u, hit.v, near);
  }

  // -------------------------------------------------------------- the words
  /** Tapping and pointing both start with the same layout. */
  noteAt(page: number, u: number, v: number) {
    const areas = this.printOf(page);
    if (!areas) return undefined;
    const { aspect } = this.ink;
    const room = whiteAt(areas, u, v, aspect);
    const ink = inkSettings.typeColor().rgb;
    if (room) return begun(room, v, ink, aspect);
    const caret = begun(
      { x0: u, x1: u + lineWidth("", SIZE.margin), y0: 0, y1: 1 },
      v,
      ink,
      aspect,
    );
    return fitNote(areas, caret, aspect);
  }

  newNote(page: number, u: number, v: number) {
    const note = this.noteAt(page, u, v);
    if (note === undefined) {
      this.aim = { page, u, v, waiting: "tap" };
      return;
    }
    if (!note) return this.app.ui.toast("There is no room to type here.");
    this.openNote(page, null, note);
  }

  postPicked() {
    if (!this.picked || !this.mayWrite("Sign in to write in books")) return;
    const { page, wash } = this.picked;
    const anchor = anchorOf(wash);
    if (anchor.length) this.newPost(page, null, anchor);
  }

  /** A post-it for underlined words. `line`: they were underlined before, and it takes that colour. */
  newPost(page: number, line: Line | null, anchor: Anchor) {
    const notes = this.ink.marks.get(page) ?? [];
    if (notes.filter((s) => isTyped(s) && s.paper).length >= MOST)
      return this.app.ui.toast(`A page takes ${MOST} post-its. Delete one to add another.`, 4000);
    const note = postIt(
      anchor,
      inkSettings.typeColor(true).rgb,
      line?.c ?? inkSettings.paperColor().rgb,
      this.ink.aspect,
    );
    this.app.sounds.play("stick");
    this.openNote(page, line, note);
  }

  /** Tab visits open spaces. Arrows place the insertion point precisely. */
  aimNote(dir: number, dx = 0, dy = 0) {
    if (this.phase !== "reading" || this.flights.length) return;
    const { aspect } = this.ink;
    let { page, u, v } = this.aim ?? { page: this.pageHere(), u: 0.5, v: 0.4 };
    if (dir) {
      const places = this.places();
      const index = places.findIndex((p) => p.page === page && p.u === u && p.v === v);
      const next =
        index < 0 ? places.at(dir > 0 ? 0 : -1) : places.at((index + dir) % places.length);
      if (next) ({ page, u, v } = next);
    } else {
      u = clamp(u + dx * 0.012, 0.015, 0.985);
      v = clamp(v + dy * 0.012 * aspect, 0.015, 0.985);
    }
    if (!this.aim) this.app.ui.toast(PLACEMENT, 4000);
    this.showAim(page, u, v);
  }

  pointTypewriter(hit: PageHit | null) {
    if (this.ink.typing || this.aim?.waiting === "tap") return;
    if (!hit || this.flights.length || this.noteUnder(hit, CLOSE_BY)) this.clearAim();
    else this.showAim(hit.page, hit.u, hit.v);
  }

  showAim(page: number, u: number, v: number) {
    const marker = this.noteAt(page, u, v);
    this.aim = { page, u, v, waiting: marker === undefined ? "point" : undefined };
    this.ink.setOver(marker ? { page, strokes: [marker] } : null);
    this.app.invalidate();
  }

  places() {
    const pages = this.solo ? [this.pageHere()] : Object.values(this.spreadPages());
    const places: { page: number; u: number; v: number }[] = [];
    for (const page of pages) {
      if (!page) continue;
      const areas = this.printOf(page);
      if (!areas) {
        // Tab may arrive before the page does. Start with the two outer margins.
        places.push({ page, u: 0.03, v: 0.5 }, { page, u: 0.9, v: 0.5 });
        continue;
      }
      const seen = new Set<string>();
      for (const u of [0.03, 0.9, 0.2, 0.5, 0.7]) {
        for (let v = 0.025; v < 1; v += 0.02) {
          const room = whiteAt(areas, u, v, this.ink.aspect);
          if (!room) continue;
          const key = [room.x0, room.x1, room.y0, room.y1].join();
          if (seen.has(key)) continue;
          seen.add(key);
          places.push({ page, u, v: (room.y0 + room.y1) / 2 });
        }
      }
    }
    return places;
  }

  clearAim() {
    if (!this.aim) return;
    this.aim = null;
    if (engineState.get().toast.text === PLACEMENT) this.app.ui.hideToast();
    this.ink.setOver(null);
    this.app.invalidate();
  }

  newNoteHere() {
    if (this.phase !== "reading" || this.flights.length) return;
    const { page, u, v } = this.aim ?? { page: this.pageHere(), u: 0.5, v: 0.4 };
    this.newNote(page, u, v);
  }

  revisitNote() {
    if (this.phase !== "reading" || this.flights.length) return;
    const pages = this.solo ? [this.pageHere()] : Object.values(this.spreadPages());
    const notes = pages.flatMap((page) =>
      page ? (this.ink.marks.get(page) ?? []).filter(isTyped).map((note) => ({ page, note })) : [],
    );
    if (!notes.length) return this.app.ui.toast("There are no typed notes here.");
    const index = notes.findIndex(({ note }) => note === this.lastNote);
    const next = notes[(index + 1) % notes.length]!;
    this.editNote(next.page, next.note);
  }

  openNote(page: number, was: TypedNote | Line | null, now = was as TypedNote) {
    this.clearAim();
    this.withdrawUndo();
    this.dropPicked();
    if (this.app.ui.panelMode) this.app.ui.closePanel(); // (one box at a time)
    if (!this.zoomed) {
      this.beforeNote = { zoom: this.zoomTarget, x: this.panTarget.x, y: this.panTarget.y };
      // Bring small letters up to reading size while keeping the line in view.
      const width = this.pageAt(this.sideWith(page), this.zoomTarget).w;
      const fit = (this.app.width - 32) / (now.pts[2]! - now.pts[0]!);
      const scale = Math.min(18 / now.w, fit) / width;
      this.zoomTarget = Math.min(4, this.zoomTarget * Math.max(1, scale));
      this.lookAt(page, (now.pts[0]! + now.pts[2]!) / 2, now.pts[1]!);
    }
    this.ink.type(page, was, now);
    this.app.ui.writing();
    this.tellTyping(true);
    this.app.invalidate();
  }

  /** What the editor shows. `fresh`: it is another note. */
  tellTyping(fresh = false, full = false) {
    const { typing } = this.ink;
    const { typing: told } = engineState.get();
    if (!typing) return engineState.set({ typing: null });
    this.placeTyping();
    const { t, c, paper } = typing.now;
    engineState.set({
      typing: {
        note: (told?.note ?? 0) + (fresh ? 1 : 0),
        text: t,
        field: fieldOf(typing.now),
        ink: idOf(TYPE_COLORS, c),
        paper: paper ? idOf(MARKER_COLORS, paper) : null,
        onPaper: !!paper,
        lined: !!typing.now.anchor,
        hand: !!typing.now.hand,
        points: Math.round(typing.now.w * 432),
        bold: typing.now.bold,
        italic: typing.now.italic,
        under: typing.now.under,
        full,
      },
    });
  }

  /** Keep the line being typed in view as a note grows or the phone keyboard rises. */
  selectNote(start: number, end: number) {
    const { typing, aspect } = this.ink;
    if (!typing) return;
    typing.selection = [start, end];
    this.ink.invalidate(typing.page, false);
    if (start !== end || typing.preview) return;

    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    const height = viewport?.height ?? this.app.height;
    const page = this.pageAt(this.sideWith(typing.page), this.zoomTarget);
    const line = caretLine(typing.now, end, aspect);
    const k = this.worldPerPx(this.zoomTarget);
    const y = this.app.height / 2 + (line - 0.5) * page.h + (this.panTarget.y - page.y) / k;
    if (y < top + 32 || y > top + height - 32) {
      this.panTarget.y += (top + height / 2 - y) * k;
      this.clampPan();
    }
  }

  typeWords(text: string) {
    const { typing } = this.ink;
    if (!typing) return;
    if (text !== typing.now.t) this.app.sounds.play("key");
    const { note, full } = this.written(typing.page, typing.now, text);
    if (!full || note.t.startsWith(typing.now.t)) this.ink.retype(note);
    this.tellTyping(false, full);
  }

  formatNote(style: NoteStyle, start: number, end: number) {
    const { typing } = this.ink;
    if (!typing) return;
    this.ink.retype(toggleStyle(typing.now, style, start, end));
    this.tellTyping();
  }

  styleNote(hand: boolean, points: number) {
    const { typing } = this.ink;
    if (!typing) return;
    const { now, page } = typing;
    const changed = { ...now, hand, w: +(clamp(points, 5, 18) / 432).toFixed(5) };
    const { note, full } = this.written(page, changed, now.t);
    if (!full) this.ink.retype(note);
    this.tellTyping(false, full);
  }

  /** Another ink, or a post-it of another colour. The next notes get it too. */
  dyeNote(key: "color" | "paper", id: string) {
    const { typing } = this.ink;
    if (!typing) return;
    const { now } = typing;
    inkSettings.set(now.paper ? "post" : "type", key, id);
    if (key === "color") this.ink.retype({ ...now, c: inkSettings.typeColor(!!now.paper).rgb });
    else if (now.paper) this.ink.retype({ ...now, paper: inkSettings.paperColor().rgb });
    this.tellTyping();
  }

  /** Put it away. It is saved, or gone if nothing is on it. */
  finishTyping() {
    if (!this.ink?.typing || !engineState.get().typing) return false;
    const { now } = this.ink.typing;
    if (this.beforeNote) {
      this.zoomTarget = this.beforeNote.zoom;
      this.panTarget.set(this.beforeNote.x, this.beforeNote.y);
      this.beforeNote = null;
    }
    const t = now.t.trimEnd();
    if (t !== now.t) {
      const { note, full } = this.written(this.ink.typing.page, now, t);
      if (!full) this.ink.retype(note);
    }
    this.held = null;
    this.lastNote = this.ink.typing?.now ?? null;
    this.ink.endTyping();
    engineState.set({ typing: null });
    this.updateBar();
    this.app.invalidate();
    return true;
  }

  foldNote() {
    const { typing } = this.ink;
    if (!typing?.now.paper) return;
    this.app.sounds.play("fold");
    if (typing.now.t.trim()) this.ink.retype({ ...typing.now, fold: true });
    this.finishTyping();
  }

  /** It goes with the words it has now, so that Undo brings back what was just typed too. Its line stays. */
  deleteNote() {
    const { ink } = this;
    const { typing } = ink;
    if (!typing) return;
    const before = ink.undoStack.length;
    this.finishTyping();
    if (typing.now.t.trim()) ink.swap(typing.page, typing.now, lineLeft(typing.now));
    if (ink.undoStack.length > before) this.offerUndo("Note deleted"); // (else it was new, and nothing was on it)
  }

  /** The last thing done took something away: say so, with the way back. */
  offerUndo(what: string) {
    this.deleted = this.ink.undoStack.at(-1)!;
    this.updateBar();
    this.app.invalidate();
    this.app.ui.toast(what, 9000, null, "undo-note");
  }

  /** Undo in the toast. It takes back that deletion, and never what was done since. */
  restoreNote() {
    const { deleted } = this;
    this.withdrawUndo();
    if (deleted && this.ink.undoStack.at(-1) === deleted) this.undo();
  }

  withdrawUndo() {
    this.deleted = null;
    if (engineState.get().toast.action === "undo-note") this.app.ui.hideToast();
  }

  unfold(page: number, s: TypedNote) {
    this.app.sounds.play("fold");
    const { fold: _, ...open } = s;
    this.ink.swap(page, s, open);
    this.updateBar();
    this.app.invalidate();
  }

  // -------------------------------------------------------------- where it lies
  /** Use the same layout for dragging, the arrow keys and the preview. */
  movedNote(page: number, now: TypedNote, u: number, v: number) {
    const { aspect } = this.ink;
    const [x, y, right, bottom] = now.pts;
    const moved = { ...now, pts: [u, v, u + right - x, v + bottom - y] };
    if (now.paper) return settled(moved, wholePage(aspect), aspect);
    const areas = this.printOf(page);
    return (areas && fitNote(areas, moved, aspect)) ?? now;
  }

  nudgeNote(dx: number, dy: number, resize = false) {
    const { typing, aspect } = this.ink;
    if (!typing) return;
    const { page, now } = typing;
    const by = 0.012;
    const [x, y, right, bottom] = now.pts;
    this.ink.retype(
      resize
        ? resizePostIt(now, right + dx * by, bottom + dy * by * aspect, aspect)
        : this.movedNote(page, now, x + dx * by, y + dy * by * aspect),
    );
    this.tellTyping();
  }

  dragNote(u: number, v: number) {
    const { typing, aspect } = this.ink;
    if (!typing) return;
    const { page, now } = typing;
    const preview = this.held?.resize
      ? resizePostIt(now, u, v, aspect)
      : this.movedNote(page, now, u, v);
    this.ink.retype(preview, true);
    this.app.invalidate();
  }

  /** Keep exactly the last preview, unless the pointer was cancelled. */
  layNote(cancel = false) {
    this.held = null;
    const { typing } = this.ink;
    if (!typing?.preview) return;
    const { now, preview } = typing;
    this.ink.retype(cancel ? now : preview);
    if (engineState.get().typing) this.tellTyping();
  }

  /** A drag on the page leaves the editor closed. */
  dropNote() {
    this.layNote();
    this.lastNote = this.ink.typing?.now ?? null;
    this.ink.endTyping();
  }

  /** By its handle: how far that is from the note's corner, on the screen. */
  grabNote(x: number, y: number, resize = false) {
    const { typing } = this.ink;
    const [u, v] = typing?.now.pts.slice(resize ? 2 : 0) ?? [];
    const corner = typing && this.pagePx(typing.page, u!, v!);
    this.held = typing && corner ? { dx: corner[0] - x, dy: corner[1] - y, resize } : null;
  }

  carryNote(x: number, y: number) {
    const { typing } = this.ink;
    if (!typing || !this.held) return;
    const at = this.spotOn(typing.page, x + this.held.dx, y + this.held.dy);
    if (at) this.dragNote(...at);
  }

  /** The field covers the note and its controls stand beside it. */
  placeTyping() {
    const { typing } = this.ink;
    if (!typing) return;
    const b = boxOf(typing.preview ?? typing.now, this.ink.aspect);
    const corners = [
      [b.x0, b.y0],
      [b.x1, b.y0],
      [b.x0, b.y1],
      [b.x1, b.y1],
    ].map(([u, v]) => this.pagePx(typing.page, u!, v!));
    const seen = corners.filter((p) => p !== null);
    if (seen.length < 4) return;
    const [xs, ys] = [seen.map((p) => p[0]), seen.map((p) => p[1])];
    const round = (x: number) => Math.round(clamp(x, -1e4, 1e4));
    spots.set({
      typing: {
        l: round(Math.min(...xs)),
        r: round(Math.max(...xs)),
        t: round(Math.min(...ys)),
        b: round(Math.max(...ys)),
      },
    });
  }

  /** Each frame: the editor goes along with its page, and shuts when that is turned. */
  followTyping() {
    // (something else was done or undone since)
    if (this.deleted && this.ink.undoStack.at(-1) !== this.deleted) this.withdrawUndo();
    if (
      this.aim &&
      (this.flights.length ||
        this.tool !== "type" ||
        !Object.values(this.spreadPages()).includes(this.aim.page))
    )
      this.clearAim();
    if (this.aim?.waiting && this.pages.get(this.aim.page)?.print) {
      const { page, u, v, waiting } = this.aim;
      if (waiting === "tap") {
        this.clearAim();
        this.newNote(page, u, v);
      } else this.showAim(page, u, v);
    }
    const { toOpen } = this;
    if (engineState.get().typing) {
      const leaf = this.leafOf.get(this.leafWith(this.ink.typing?.page ?? -9));
      if (!leaf?.resting) this.finishTyping();
      else this.placeTyping();
    } else if (toOpen && this.phase === "reading" && !this.flights.length && !this.fan) {
      this.toOpen = null;
      const { page, note } = toOpen;
      // (you may have gone elsewhere, or it was erased)
      const here = Object.values(this.spreadPages()).includes(page);
      if (here && this.ink.marks.get(page)?.includes(note)) this.editNote(page, note);
    }
  }

  /** Open it, unfolded. */
  editNote(page: number, note: TypedNote) {
    const { fold, ...open } = note;
    this.openNote(page, note, fold ? open : note);
  }

  /** From the list of notes: go there, and open it. */
  goToNote(page: number, note: TypedNote) {
    this.toOpen = { page, note };
    this.goToPage(page);
    this.app.invalidate();
  }

  /** The typewriter comes down: on a note, to open or to move it, or on an empty spot. */
  takeNote(hit: PageHit) {
    this.clearAim();
    const note = this.noteUnder(hit, CLOSE_BY);
    const [x0, y0] = note ? note.pts : [0, 0];
    return { note, du: hit.u - x0!, dv: hit.v - y0! };
  }
}
