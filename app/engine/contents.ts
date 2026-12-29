// What an open book's own panel shows: a search through its words, its contents, its pages, and your notes in it. And the
// finds to step through over the page, while the panel is shut.

import { engineState } from "./events.ts";
import type { UI } from "./interface.ts";
import { firstInside, pageOf } from "./leaves.ts";
import type { Reader } from "./reader.ts";
import { scrapOf } from "./scribble.ts";
import * as store from "./store.ts";
import type { PageWords } from "./text.ts";
import { notesOn } from "./textmarks.ts";
import type { TypedNote } from "./typed.ts";
import { type BookPart, firstLines, lineAt, type NoteRow, outlineRows } from "./views.ts";
import { wordsUnder } from "./words.ts";

export const AT_ONCE = 120; // rows of finds laid out at a time
const BEFORE = 30; // … of them before your place

type Mark = { row: Extract<NoteRow, { kind: "mark" }>; note: ReturnType<typeof notesOn>[number] };

export class Contents {
  /** The part that was open last */
  private last?: BookPart;
  /** The finds that are laid out, from … to; null: the panel doesn't show them */
  private laid: { from: number; to: number } | null = null;
  /** The notes as they are shown now: words that come for others are too late */
  private notes: NoteRow[] = [];
  /** The typed ones among them, by the key of their row */
  private typed = new Map<string, { page: number; note: TypedNote }>();
  private ui: UI;

  constructor(ui: UI) {
    this.ui = ui;
  }

  private get reader() {
    return this.ui.app.reader;
  }
  /** What a search goes through: the open book, or a dictionary that lies there alone. */
  get searched(): Reader {
    return this.ui.consulting ? this.ui.app.lexicon.reader : this.reader;
  }
  private get open() {
    return this.ui.panelMode === "book" && this.searched.isOpen;
  }

  /** What the panel starts with. `finding`: at what was looked for last. */
  start(asked: BookPart | null, finding: boolean) {
    const { search } = this.searched;
    const { contents } = engineState.get();
    const has = this.outline().length > 0;
    let part = asked ?? this.last ?? "contents";
    if (part === "contents" && !has) part = "pages";
    this.laid = null;
    engineState.set({
      contents: {
        ...this.view(part),
        visit: (contents?.visit ?? 0) + 1,
        query: finding && search ? search.q : "",
      },
      finds: null,
      written: null,
      searched: 0, // (whoever wants to search says so after this)
    });
    this.showPart(part);
    if (finding && search) this.search(search.q);
  }

  showPart(part: BookPart) {
    const { contents } = engineState.get();
    if (!contents) return;
    // (a book without contents opens at its pages: the next one needn't)
    if (part !== "pages" || contents.outline.length) this.last = part;
    engineState.set({ contents: { ...contents, part } });
    if (part === "notes") this.syncNotes();
  }

  /** Bookmarks, page numbers or the outline have changed. */
  sync() {
    const { contents } = engineState.get();
    if (!this.open || !contents) return;
    engineState.set({ contents: { ...contents, ...this.view(contents.part) } });
    if (contents.part === "notes") this.syncNotes();
  }

  private outline() {
    if (this.ui.consulting) return [];
    const { outline, meta } = this.reader;
    return outline || meta.outline || [];
  }

  chapterAt(page: number) {
    const lines = this.outline();
    return lines[lineAt(lines, page, { rtl: !!this.reader.meta.rtl, solo: true })]?.title;
  }

  private view(part: BookPart) {
    const { at } = this.ui.app.lexicon;
    if (this.ui.consulting) {
      // (it is only searched)
      const title = at?.dict.label ?? "";
      const none = { outline: [], pages: [], here: -1, loaded: false, shape: "1" };
      return { part, title, dictionary: true, ...none };
    }
    const r = this.reader;
    const { meta, solo } = r;
    const { from, pages, Wp, Hp } = r.d;
    const rtl = !!meta.rtl;
    const page = r.pageHere();
    const now = new Set(solo ? [page] : Object.values(r.spreadPages()));
    const flags = new Set((meta.bookmarks || []).map((s) => pageOf(from, pages, s)));
    const all = [];
    for (let n = firstInside(from); n <= pages; n++)
      all.push({ page: n, label: r.pageName(n), here: now.has(n), flagged: flags.has(n) });
    if (rtl) all.reverse();
    return {
      part,
      title: meta.title,
      dictionary: false,
      notesState: r.notesState,
      outline: outlineRows(this.outline(), (n) => r.pageName(n)),
      here: lineAt(firstLines(this.outline()), page, { rtl, solo }),
      pages: all,
      loaded: !!r.doc,
      shape: (Wp / Hp).toFixed(4),
    };
  }

  // ------------------------------------------------------------------ the search
  /** Look for these words; for none: stop looking. */
  search(words: string) {
    const r = this.searched;
    const { contents } = engineState.get();
    if (!this.open || !contents || !r.text) return;
    engineState.set({ contents: { ...contents, query: words } });
    const q = words.trim();
    if (q) r.lookFor(q, r.search?.q === q);
    else r.endSearch();
    this.laid = null;
    if (r.search) {
      const at = this.place();
      const from = Math.max(0, at - BEFORE);
      this.laid = { from, to: from + AT_ONCE };
    }
    this.syncFinds(true);
  }

  /** Enter: go to the find after the last one, or the first from here on. */
  goOn(words: string) {
    this.search(words);
    const r = this.searched;
    const s = r.search;
    if (!s?.hits.length) return;
    this.ui.closePanel();
    r.goToFind(s.at < 0 ? r.findHere() : s.at + 1);
  }

  /** The list was scrolled to one of its ends. */
  more(where: "before" | "after") {
    if (!this.laid) return;
    if (where === "before") this.laid.from = Math.max(0, this.laid.from - AT_ONCE);
    else this.laid.to += AT_ONCE;
    this.syncFinds();
  }

  /** The find that the list opens at */
  private place() {
    const { search } = this.searched;
    if (!search?.hits.length) return 0;
    return search.at >= 0 ? search.at : this.searched.findHere();
  }

  /** `anew`: it is another search, and the list opens at your place. */
  private syncFinds(anew = false) {
    const r = this.searched;
    const { search: s, text } = r;
    const { finds } = engineState.get();
    if (!this.laid || !s || !text) return engineState.set({ finds: null });
    const { from, to } = this.laid;
    const { ready, done, empty } = r.read;
    engineState.set({
      finds: {
        run: (finds?.run ?? 0) + (anew ? 1 : 0),
        place: anew ? this.place() : (finds?.place ?? 0),
        count: s.hits.length,
        ready,
        done: Math.round(100 * done),
        wordless: ready && empty,
        from,
        more: to < s.hits.length,
        rows: s.hits.slice(from, to).map((hit, i) => {
          const [before, words, after] = r.around(hit);
          const label = r.placeOf(hit);
          return { at: from + i, here: from + i === s.at, before, words, after, label };
        }),
      },
    });
  }

  /** More of the book has been read. */
  onText() {
    if (this.open && this.laid) this.syncFinds();
    this.syncFinder();
  }

  /** The finds to step through, over the page while the panel is shut. */
  syncFinder() {
    const r = this.searched;
    const s = r?.isOpen && r.phase !== "closing" && this.ui.panelMode !== "book" ? r.search : null;
    engineState.set({ finder: s && { q: s.q, at: s.at, count: s.hits.length } });
  }

  // ------------------------------------------------------------------ what you marked and wrote
  /** In the order of the pages: bookmarks, highlighted words, a look at what you wrote. */
  private syncNotes() {
    const r = this.reader;
    const { meta, ink, nums } = r;
    if (!ink || !nums) return;
    const chapters = this.outline();
    const chapter = (page: number) => chapters[lineAt(chapters, page, { rtl: !!meta.rtl })]?.title;
    const found: { y: number; row: NoteRow }[] = [];
    const marks: Mark[] = [];
    this.typed.clear();
    for (const s of meta.bookmarks || []) {
      const page = pageOf(r.d.from, meta.pages, s);
      const name = meta.flagNames?.[s] || "";
      const hint = chapter(page) || "Bookmark";
      const row: NoteRow = {
        kind: "flag",
        key: `flag-${s}`,
        page,
        label: r.pageName(page),
        spread: s,
        name,
        hint,
      };
      found.push({ y: -1, row });
    }
    for (const page of ink.pagesWithMarks())
      notesOn(ink.marks.get(page)!, ink.aspect).forEach((note, i) => {
        if (note.typed) {
          const { t, paper } = note.typed;
          const key = `${page}-${i}`;
          const colour = paper ? `rgb(${paper.join(",")})` : null;
          this.typed.set(key, { page, note: note.typed });
          const row: NoteRow = {
            kind: "typed",
            hand: !!note.typed.hand,
            bold: note.typed.bold,
            italic: note.typed.italic,
            under: note.typed.under,
            key,
            page,
            label: r.pageName(page),
            colour,
            words: t,
          };
          found.push({ y: note.y, row });
          return;
        }
        const row: Mark["row"] = {
          kind: "mark",
          key: `${page}-${i}`,
          page,
          label: r.pageName(page),
          lined: !!note.line,
          colour: note.color ? `rgb(${note.color.join(",")})` : null,
          words: "",
          scrap: note.color ? null : scrapOf(note, ink.aspect),
        };
        found.push({ y: note.y, row });
        marks.push({ row, note });
      });
    found.sort(
      (a, b) => (meta.rtl ? b.row.page - a.row.page : a.row.page - b.row.page) || a.y - b.y,
    );
    const rows = (this.notes = found.map((f) => f.row));
    engineState.set({ written: [...rows] });
    for (const mark of marks) if (mark.note.color) this.readWords(mark, rows);
  }

  /** What a highlighter lies on, in words; how it looks, on a scan without any. */
  private readWords({ row, note }: Mark, rows: NoteRow[]) {
    const r = this.reader;
    const say = (t: PageWords | null) => {
      if (this.notes !== rows) return;
      const words = note.strokes
        .map((s) => (s.t != null || !t ? s.t : wordsUnder(t, s)))
        .filter(Boolean)
        .join(" ")
        .replace(/(\p{L})[-\u00ad¬] (?=\p{Ll})/gu, "$1");
      const scrap = words ? null : scrapOf(note, r.ink!.aspect);
      const i = rows.findIndex((x) => x.key === row.key);
      rows[i] = { ...row, words, scrap };
      engineState.set({ written: [...rows] });
    };
    if (note.strokes.every((s) => s.t != null)) return say(null);
    const t = r.text!.words(row.page, say);
    if (t) say(t);
    else if (!r.doc) say(null);
  }

  nameBookmark(spread: number, name: string) {
    store.nameBookmark(this.reader.meta, spread, name.trim() || null);
    this.reader.syncFlags();
  }

  openTyped(key: string) {
    const its = this.typed.get(key);
    this.ui.closePanel();
    if (its) this.reader.goToNote(its.page, its.note);
  }

  copyNotes() {
    const { meta } = this.reader;
    const lines = this.notes.flatMap((x) =>
      x.kind !== "flag" && x.words ? `${x.words} (${x.label})` : [],
    );
    const title = [meta.author, meta.title].filter(Boolean).join(", ");
    void this.ui.copy(`${title}\n\n${lines.join("\n\n")}`);
  }
}
