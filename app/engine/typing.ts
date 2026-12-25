// The typewriter on the open book: a note begun in the margin or on a post-it, changed, moved, folded and put away. The
// words are typed in components/typed-note.tsx, and show on the page as they come. Mixed into Reader (reader.ts).

import { clamp } from "./anim.ts";
import { engineState, spots } from "./events.ts";
import type { PageHit } from "./gestures.ts";
import { inkSettings, MARKER_COLORS, TYPE_COLORS } from "./ink.ts";
import type { ReaderPart } from "./reader-part.ts";
import {
  begun,
  type Box,
  boxOf,
  isTyped,
  marginAt,
  MOST,
  onPaper,
  type Print,
  settled,
  type TypedNote,
  wholePage,
  withWords,
} from "./typed.ts";
import type { Rgb } from "./types.ts";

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
  declare held: { dx: number; dy: number } | null;

  /** The typewriter's letters have come. */
  redrawTyped() {
    for (const [page, strokes] of this.ink.marks)
      if (strokes.some(isTyped)) this.ink.invalidate(page);
  }

  /** Where the page is printed, as far as its words are known. */
  printOf(page: number): Print | null {
    const across = this.column(page);
    const lines = across && this.text!.words(page)?.lines;
    if (!lines) return null;
    return {
      ...across,
      t: Math.min(...lines.map((l) => l.y0)),
      b: Math.max(...lines.map((l) => l.y1)),
    };
  }

  /** Where a note may lie: a post-it anywhere, others in their margin. */
  roomFor(page: number, s: TypedNote): Box {
    const { aspect } = this.ink;
    const [x0, y0, x1, y1] = s.pts as [number, number, number, number];
    const its = s.paper ? null : marginAt(this.printOf(page), (x0 + x1) / 2, (y0 + y1) / 2, aspect);
    return its ?? wholePage(aspect);
  }

  noteUnder(hit: PageHit | null, near = 0) {
    return hit && this.ink.noteAt(hit.page, hit.u, hit.v, near);
  }

  // -------------------------------------------------------------- the words
  /** Begin a note there: in the margin, or on a post-it where there is print. */
  newNote(page: number, u: number, v: number) {
    const { aspect } = this.ink;
    const margin = marginAt(this.printOf(page), u, v, aspect);
    if (!margin && !this.roomForPaper(page)) return;
    const [ink, paper] = [inkSettings.typeColor().rgb, inkSettings.paperColor().rgb];
    this.openNote(page, null, begun({ u, v, margin, ink, paper }, aspect));
  }

  /** Is there room for one more post-it? If not, say so. */
  roomForPaper(page: number) {
    if (this.ink.papers(page).length < MOST) return true;
    this.app.ui.toast(`A page takes ${MOST} post-its. Erase one to add another.`, 4000);
    return false;
  }

  /** A post-it in the middle of the page you are at: for someone who has only the keys. */
  newNoteHere() {
    if (this.phase === "reading" && !this.flights.length) this.newNote(this.pageHere(), 0.5, 0.4);
  }

  openNote(page: number, was: TypedNote | null, now = was!) {
    this.dropPicked();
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
        ink: idOf(TYPE_COLORS, c),
        paper: paper ? idOf(MARKER_COLORS, paper) : null,
        onPaper: !!paper,
        full,
      },
    });
  }

  typeWords(text: string) {
    const { typing, aspect } = this.ink;
    if (!typing) return;
    const room = this.roomFor(typing.page, typing.now);
    const { note, full } = withWords(typing.now, text, room, aspect);
    this.ink.retype(note);
    this.tellTyping(false, full);
  }

  /** Another ink, or a post-it of another colour. The next notes get it too. */
  dyeNote(key: "color" | "paper", id: string) {
    inkSettings.set("type", key, id);
    const { typing } = this.ink;
    if (!typing) return;
    const { now } = typing;
    if (key === "color") this.ink.retype({ ...now, c: inkSettings.typeColor().rgb });
    else if (now.paper) this.ink.retype({ ...now, paper: inkSettings.paperColor().rgb });
    this.tellTyping();
  }

  /** Put it away. It is saved, or gone if nothing is on it. */
  finishTyping() {
    if (!this.ink?.typing || !engineState.get().typing) return false;
    const { now } = this.ink.typing;
    const t = now.t.trimEnd();
    if (t !== now.t)
      this.ink.retype(
        withWords(now, t, this.roomFor(this.ink.typing.page, now), this.ink.aspect).note,
      );
    this.ink.endTyping();
    engineState.set({ typing: null });
    this.updateBar();
    this.app.invalidate();
    return true;
  }

  foldNote() {
    const { typing } = this.ink;
    if (!typing?.now.paper) return;
    if (typing.now.t.trim()) this.ink.retype({ ...typing.now, fold: true });
    this.finishTyping();
  }

  deleteNote() {
    const { typing } = this.ink;
    if (!typing) return;
    this.ink.retype({ ...typing.now, t: "" });
    this.finishTyping();
  }

  unfold(page: number, s: TypedNote) {
    const { fold: _, ...open } = s;
    this.ink.swap(page, s, open);
    this.updateBar();
    this.app.invalidate();
  }

  // -------------------------------------------------------------- where it lies
  /** The arrow keys move the note that is open: across and down, in steps. */
  nudgeNote(dx: number, dy: number) {
    const { typing, aspect } = this.ink;
    if (!typing) return;
    const { page, now } = typing;
    const by = 0.012;
    const [x0, y0, x1, y1] = now.pts as [number, number, number, number];
    const pts = [x0 + dx * by, y0 + dy * by * aspect, x1 + dx * by, y1 + dy * by * aspect];
    this.ink.retype(settled({ ...now, pts }, this.roomFor(page, now), aspect));
    this.tellTyping();
  }

  /** Dragged: its corner is at (u, v) now. */
  dragNote(u: number, v: number) {
    const { typing, aspect } = this.ink;
    if (!typing) return;
    const { now } = typing;
    const [x0, y0, x1, y1] = now.pts as [number, number, number, number];
    const pts = [u, v, u + x1 - x0, v + y1 - y0];
    this.ink.retype(settled({ ...now, pts }, wholePage(aspect), aspect));
    this.app.invalidate();
  }

  /** Lay it down. What came from the margin gets a post-it where there is print: it could not be read there. */
  layNote() {
    const { typing, aspect } = this.ink;
    if (!typing) return;
    const { page, now } = typing;
    if (!now.paper) {
      const [x0, y0, x1, y1] = now.pts as [number, number, number, number];
      const margin = marginAt(this.printOf(page), (x0 + x1) / 2, (y0 + y1) / 2, aspect);
      // (no wider than the margin that it is in now)
      const narrow = margin && Math.min(x1, x0 + margin.x1 - margin.x0);
      const laid =
        margin && withWords({ ...now, pts: [x0, y0, narrow!, y1] }, now.t, margin, aspect);
      if (laid && !laid.full) this.ink.retype(laid.note);
      // (one more than a page takes can still be read, but not over the print)
      else this.ink.retype(onPaper(now, inkSettings.paperColor().rgb, aspect));
    }
    this.tellTyping();
  }

  /** … and it isn't open. */
  dropNote() {
    this.layNote();
    this.ink.endTyping();
    engineState.set({ typing: null });
  }

  /** By its handle: how far that is from the note's corner, on the screen. */
  grabNote(x: number, y: number) {
    const { typing } = this.ink;
    const [u, v] = typing?.now.pts ?? [];
    const corner = typing && this.pagePx(typing.page, u!, v!);
    this.held = corner ? { dx: corner[0] - x, dy: corner[1] - y } : null;
  }

  carryNote(x: number, y: number) {
    const { typing } = this.ink;
    if (!typing || !this.held) return;
    const at = this.spotOn(typing.page, x + this.held.dx, y + this.held.dy);
    if (at) this.dragNote(...at);
  }

  /** The editor stands beside the note, wherever that is on the screen now. */
  placeTyping() {
    const { typing } = this.ink;
    if (!typing) return;
    const b = boxOf(typing.now, this.ink.aspect);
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
    const note = this.noteUnder(hit, CLOSE_BY);
    const [x0, y0] = note ? note.pts : [0, 0];
    return { note, du: hit.u - x0!, dv: hit.v - y0! };
  }
}
