// The typewriter on the open book: a note begun in the margin or on a post-it, changed, moved, folded and put away. The
// words are typed in components/typed-note.tsx, and show on the page as they come. Mixed into Reader (reader.ts).

import { clamp } from "./anim.ts";
import { engineState, spots } from "./events.ts";
import type { PageHit } from "./gestures.ts";
import { inkSettings, MARKER_COLORS, TYPE_COLORS } from "./ink.ts";
import { whiteAt } from "./note-space.ts";
import type { ReaderPart } from "./reader-part.ts";
import {
  begun,
  type Box,
  boxOf,
  isTyped,
  marginAt,
  MOST,
  type NoteStyle,
  onPaper,
  settled,
  SIZE,
  toggleStyle,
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
  declare held: { dx: number; dy: number; note: TypedNote } | null;

  /** The typewriter's letters have come. */
  redrawTyped() {
    for (const [page, strokes] of this.ink.marks)
      if (strokes.some(isTyped)) this.ink.invalidate(page);
  }

  declare aim: { page: number; u: number; v: number } | null;
  declare beforeNote: { zoom: number; x: number; y: number } | null;
  declare lastNote: TypedNote | null;

  /** Lines, illustrations and other notes all take up space. */
  printOf(page: number) {
    const areas = this.pages.get(page)?.print;
    const lines = this.text?.words(page)?.lines;
    if (!areas && !lines?.length) return null;
    const notes = this.ink
      .shown(page)
      .filter(isTyped)
      .filter((n) => n !== this.ink.typing?.now);
    return [...(areas ?? []), ...(lines ?? []), ...notes.map((n) => boxOf(n, this.ink.aspect))];
  }

  spaceAt(page: number, u: number, v: number, w = SIZE.margin, width?: number) {
    const areas = this.printOf(page);
    return areas
      ? whiteAt(areas, u, v, this.ink.aspect, w, width)
      : marginAt(null, u, v, this.ink.aspect);
  }

  roomFor(page: number, s: TypedNote): Box {
    const { aspect } = this.ink;
    if (s.paper) return wholePage(aspect);
    const b = boxOf(s, aspect);
    const room = this.spaceAt(page, b.x0, b.y0 + s.w * aspect * 0.64, s.w, b.x1 - b.x0);
    // Opening a note on a newly set page must never cut off its existing text.
    if (!room) return b;
    return { ...room, y0: Math.min(room.y0, b.y0), y1: Math.max(room.y1, b.y1) };
  }

  noteUnder(hit: PageHit | null, near = 0) {
    return hit && this.ink.noteAt(hit.page, hit.u, hit.v, near);
  }

  // -------------------------------------------------------------- the words
  /** Begin a note there: in the margin, or on a post-it where there is print. */
  newNote(page: number, u: number, v: number) {
    const { aspect } = this.ink;
    const margin = this.spaceAt(page, u, v);
    if (!margin && !this.roomForPaper(page)) return;
    const [ink, paper] = [inkSettings.typeColor().rgb, inkSettings.paperColor().rgb];
    if (!margin) this.app.sounds.play("stick");
    this.openNote(page, null, begun({ u, v, margin, ink, paper }, aspect));
  }

  /** Is there room for one more post-it? If not, say so. */
  roomForPaper(page: number) {
    if (this.ink.papers(page).length < MOST) return true;
    this.app.ui.toast(`A page takes ${MOST} post-its. Erase one to add another.`, 4000);
    return false;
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
    this.aim = { page, u, v };
    const margin = this.spaceAt(page, u, v);
    const marker = begun(
      { u, v, margin, ink: inkSettings.typeColor().rgb, paper: inkSettings.paperColor().rgb },
      aspect,
    );
    this.ink.setOver({ page, strokes: [{ ...marker, t: "|" }] });
    this.app.invalidate();
  }

  places() {
    const pages = this.solo ? [this.pageHere()] : Object.values(this.spreadPages());
    const places: { page: number; u: number; v: number }[] = [];
    for (const page of pages) {
      if (!page) continue;
      const areas = this.printOf(page);
      const seen = new Set<string>();
      for (const u of [0.03, 0.9, 0.2, 0.5, 0.7]) {
        for (let v = 0.025; v < 1; v += 0.02) {
          const room = areas
            ? whiteAt(areas, u, v, this.ink.aspect)
            : marginAt(null, u, v, this.ink.aspect);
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

  openNote(page: number, was: TypedNote | null, now = was!) {
    this.clearAim();
    this.dropPicked();
    if (!this.zoomed) {
      this.beforeNote = { zoom: this.zoomTarget, x: this.panTarget.x, y: this.panTarget.y };
      this.zoomTarget = Math.min(4, this.zoomTarget * 1.55);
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
        ink: idOf(TYPE_COLORS, c),
        paper: paper ? idOf(MARKER_COLORS, paper) : null,
        onPaper: !!paper,
        hand: !!typing.now.hand,
        points: Math.round(typing.now.w * 432),
        bold: typing.now.bold,
        italic: typing.now.italic,
        under: typing.now.under,
        full,
      },
    });
  }

  typeWords(text: string) {
    const { typing, aspect } = this.ink;
    if (!typing) return;
    if (text !== typing.now.t) this.app.sounds.play("key");
    const room = this.roomFor(typing.page, typing.now);
    const { note, full } = withWords(typing.now, text, room, aspect);
    if (full && !typing.now.paper && this.roomForPaper(typing.page)) {
      const paper = onPaper(typing.now, inkSettings.paperColor().rgb, aspect, true);
      const longer = withWords(paper, text, wholePage(aspect), aspect);
      if (!longer.full) {
        this.app.sounds.play("stick");
        this.ink.retype(longer.note);
        this.tellTyping();
        return;
      }
    }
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
    const { typing, aspect } = this.ink;
    if (!typing) return;
    const { now, page } = typing;
    const changed = { ...now, hand, w: +(clamp(points, 5, 18) / 432).toFixed(5) };
    const { note, full } = withWords(changed, now.t, this.roomFor(page, now), aspect);
    if (full) {
      if (now.paper || !this.roomForPaper(page)) return this.tellTyping(false, true);
      const paper = onPaper(changed, inkSettings.paperColor().rgb, aspect, true);
      if (paper.pts[3]! > 1) return this.tellTyping(false, true);
      this.ink.retype(paper);
      this.app.sounds.play("stick");
    } else this.ink.retype(note);
    this.tellTyping();
  }

  /** Try the old spot first, then the nearest white space with room for all the words. */
  convertNote() {
    const { typing, aspect } = this.ink;
    if (!typing) return;
    const { page, now } = typing;
    if (!now.paper) {
      if (!this.roomForPaper(page)) return;
      const next = onPaper(now, inkSettings.paperColor().rgb, aspect, true);
      if (next.pts[3]! > 1) return this.tellTyping(false, true);
      this.ink.retype(next);
      this.app.sounds.play("stick");
    } else {
      const { paper: _, origin, fold: _fold, ...ink } = now;
      const [x, y, right] = origin ?? (now.pts as [number, number, number, number]);
      const distance = ({ u, v }: { u: number; v: number }) => Math.hypot(u - x, (v - y) / aspect);
      const places = this.places()
        .filter((p) => p.page === page)
        .sort((a, b) => distance(a) - distance(b));
      const first = { page, u: x, v: y + 0.64 * ink.w * aspect };
      const found = [first, ...places].some((place) => {
        const room = this.spaceAt(
          page,
          place.u,
          place.v,
          ink.w,
          origin && place === first ? right - x : undefined,
        );
        if (!room) return false;
        const left = room.x0;
        const end = origin && place === first ? Math.min(right, room.x1) : room.x1;
        if (end - left < ink.w * 1.25) return false;
        const top = place.v - 0.64 * ink.w * aspect;
        const { note, full } = withWords(
          { ...ink, pts: [left, top, end, top] },
          now.t,
          room,
          aspect,
        );
        if (full) return false;
        this.ink.retype(note);
        this.lookAt(page, left, top);
        return true;
      });
      if (!found) return this.app.ui.toast("Try smaller letters to fit this note on the page.");
      this.app.sounds.play("fold");
    }
    this.tellTyping();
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
    if (this.beforeNote) {
      this.zoomTarget = this.beforeNote.zoom;
      this.panTarget.set(this.beforeNote.x, this.beforeNote.y);
      this.beforeNote = null;
    }
    const t = now.t.trimEnd();
    if (t !== now.t) {
      const { note, full } = withWords(
        now,
        t,
        this.roomFor(this.ink.typing.page, now),
        this.ink.aspect,
      );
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

  deleteNote() {
    const { typing } = this.ink;
    if (!typing) return;
    this.ink.retype({ ...typing.now, t: "" });
    this.finishTyping();
  }

  unfold(page: number, s: TypedNote) {
    this.app.sounds.play("fold");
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
    const room = now.paper
      ? wholePage(aspect)
      : this.spaceAt(page, pts[0]!, pts[1]! + now.w * aspect * 0.64, now.w, x1 - x0);
    if (!room || room.y1 - room.y0 < y1 - y0 - 0.0001) return;
    this.ink.retype(settled({ ...now, pts }, room, aspect));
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
    const previous = this.held?.note ?? typing.was ?? now;
    this.held = null;
    if (!now.paper) {
      const [x0, y0, x1, y1] = now.pts as [number, number, number, number];
      const margin = this.spaceAt(page, x0, y0 + now.w * aspect * 0.64, now.w);
      // (no wider than the margin that it is in now)
      const narrow = margin && Math.min(x1, x0 + margin.x1 - margin.x0);
      const laid =
        margin && withWords({ ...now, pts: [x0, y0, narrow!, y1] }, now.t, margin, aspect);
      if (laid && !laid.full) this.ink.retype(laid.note);
      else if (this.roomForPaper(page)) {
        const paper = onPaper(now, inkSettings.paperColor().rgb, aspect, true);
        if (paper.pts[3]! > 1) this.ink.retype(previous);
        else {
          paper.origin = [previous.pts[0]!, previous.pts[1]!, previous.pts[2]!, previous.w];
          this.ink.retype(paper);
          this.app.sounds.play("stick");
        }
      } else this.ink.retype(previous);
    }
    this.tellTyping();
  }

  /** … and it isn't open. */
  dropNote() {
    this.layNote();
    this.lastNote = this.ink.typing?.now ?? null;
    this.ink.endTyping();
    engineState.set({ typing: null });
  }

  /** By its handle: how far that is from the note's corner, on the screen. */
  grabNote(x: number, y: number) {
    const { typing } = this.ink;
    const [u, v] = typing?.now.pts ?? [];
    const corner = typing && this.pagePx(typing.page, u!, v!);
    this.held =
      typing && corner ? { dx: corner[0] - x, dy: corner[1] - y, note: typing.now } : null;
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
    if (
      this.aim &&
      (this.flights.length ||
        this.tool !== "type" ||
        !Object.values(this.spreadPages()).includes(this.aim.page))
    )
      this.clearAim();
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
