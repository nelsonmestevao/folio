// What the panels show, as plain values: made from the engine's own books and settings while a panel is open, and read by
// the interface through the state in events.ts. Text in here may come from a stranger's book: it is only ever shown as text.

import { sectionsOf } from "./arrange.ts";
import { type BindingKind, defaultBinding } from "./binding.ts";
import { fromOf, pageOf, pagesAt, readTo } from "./leaves.ts";
import type { App } from "./main.ts";
import { flagsOf } from "./markers.ts";
import type { Emphasis } from "./note-text.ts";
import { Numbers } from "./text.ts";
import type { BookMeta, Look, Outline, PaperChoice } from "./types.ts";

const LINES = 400; // of a book's contents
const MARKED = 300; // pages with marks

/** A page and what it is called. */
export type PageRow = { page: number; label: string };
/** A line of a book's contents. One that leads nowhere has no page. */
export type OutlineRow = { title: string; depth: number; page: number | null; label: string };

/** One book, as its details show it. */
export type BookView = {
  id: string;
  title: string;
  author: string;
  /** You added it: only then can it be renamed or deleted */
  canEdit: boolean;
  /** It is open */
  reading: boolean;
  /** Where you are: a page's name, or null at the very front */
  at: string | null;
  last: string;
  pages: number;
  /** Percent */
  read: number;
  contents: "loading" | "ready" | "failed";
  flags: (PageRow & { name: string })[];
  marked: PageRow[];
  outline: OutlineRow[];
  /** The line of its contents that you are at (-1: none) */
  here: number;
  shelf: string | null;
  section: string;
  sections: string[];
  look: Look;
  paper: PaperChoice;
  /** That paper is its own, and not the library's */
  ownPaper: boolean;
  /** What its style is written on, papyrus say */
  sheet: string | null;
  fileName: string;
  size: number;
};

export type BookPart = "contents" | "pages" | "notes";

/** An open book's own panel. */
export type ContentsView = {
  /** Another each time that it is opened */
  visit: number;
  /** What was typed to search for */
  query: string;
  part: BookPart;
  title: string;
  /** It is one that lies there alone: it can only be searched */
  dictionary: boolean;
  notesState?: "loading" | "ready" | "failed";
  outline: OutlineRow[];
  here: number;
  pages: (PageRow & { here: boolean; flagged: boolean })[];
  /** Its PDF is here: only then can a page be drawn small */
  loaded: boolean;
  /** How wide its pages are, for their height */
  shape: string;
};

/** What a search has found, as far as it is laid out. */
export type FindsView = {
  /** Another for each search */
  run: number;
  /** The find that the list opens at */
  place: number;
  count: number;
  /** The whole book has been read; `done`: percent */
  ready: boolean;
  done: number;
  /** A scan: there are no words in it */
  wordless: boolean;
  /** The number of the first row; are there more after the last? */
  from: number;
  more: boolean;
  rows: {
    at: number;
    here: boolean;
    before: string;
    words: string;
    after: string;
    label: string;
  }[];
};

/** A bookmark, or what is marked at one place: its words, or a drawing of it. */
export type NoteRow = PageRow & { key: string } & (
    | { kind: "flag"; spread: number; name: string; hint: string }
    /** lined: underlined, not highlighted */
    | {
        kind: "mark";
        lined: boolean;
        colour: string | null;
        words: string;
        scrap: HTMLCanvasElement | null;
      }
    /** colour: of its post-it; null: it stands in the margin */
    | (Emphasis & { kind: "typed"; colour: string | null; words: string; hand: boolean })
  );

/** One of your shelves, or (without an id) the books that stand on none. */
export type ShelfView = {
  id: string | null;
  name: string;
  sections: string[];
  /** Every book: is it on this shelf, or on which other one? */
  books: { id: string; title: string; on: boolean; other: string }[];
};

export type SettingsPart = "app" | "help";

/** What holds for every book, in this browser. */
export type SettingsView = {
  part: SettingsPart;
  /** The library's paper: every book's without its own */
  paper: PaperChoice;
  sounds: boolean;
  wears: boolean;
  strong: boolean;
  /** What new books are bound in */
  binding: BindingKind;
  /** There is something to back up */
  hasBooks: boolean;
};

/** How far a book has been read, in percent. */
export const share = (meta: Pick<BookMeta, "rtl" | "spread" | "pages" | "from">) =>
  meta.pages ? Math.min(100, Math.round((100 * readTo(meta)) / meta.pages)) : 0;

const byTitle = (a: BookMeta, b: BookMeta) =>
  (a.title || "").localeCompare(b.title || "", undefined, { sensitivity: "base", numeric: true });

/** The lines that a panel lays out. */
export const firstLines = (outline: Outline[]) => outline.slice(0, LINES);
export const outlineRows = (outline: Outline[], name: (page: number) => string): OutlineRow[] =>
  firstLines(outline).map(({ title, page, depth }) => ({
    title,
    page,
    depth: Math.min(3, depth),
    label: page ? name(page) : "",
  }));

/** The last line of the contents that begins at `page` or before it; `page` can be the left one of two. */
export function lineAt(outline: Outline[], page: number, { rtl = false, solo = false } = {}) {
  const until = page + (solo ? 0 : 1);
  let here = -1;
  outline.forEach((o, i) => {
    if (o.page && (rtl ? o.page >= page : o.page <= until)) here = i;
  });
  return here;
}

/** The printed name of the page the reader will return to. */
export function resumeAt(
  meta: Pick<BookMeta, "pages" | "from" | "rtl" | "spread" | "side" | "near" | "nums" | "own">,
) {
  if (!readTo(meta)) return null;
  const { left, right } = pagesAt(fromOf(meta), meta.pages, meta.spread);
  const near = meta.near?.page;
  const nums = new Numbers(meta);
  if (near && (near === left || near === right)) return nums.name(near);
  if (meta.side === 1 && right) return nums.name(right);
  // The blank back of the last leaf still stands for the last page.
  return nums.name(pageOf(fromOf(meta), meta.pages, meta.spread));
}

export function bookView(
  app: App,
  meta: BookMeta,
  outline: Outline[],
  marked: number[],
  contents: BookView["contents"],
): BookView {
  const { reader } = app;
  const reading = reader.isOpen && reader.meta.id === meta.id;
  const spread = (reading ? reader.s : meta.spread) || 0;
  const page = pageOf(fromOf(meta), meta.pages, spread);
  const nums = new Numbers(meta);
  const sheet = meta.text?.sheet;
  return {
    id: meta.id,
    title: meta.title,
    author: meta.author || "",
    canEdit: !!meta.canEdit,
    reading,
    at: reading ? nums.name(page) : resumeAt(meta),
    contents,
    last: nums.name(meta.pages),
    pages: meta.pages,
    read: share({ ...meta, spread }),
    // (an open book has these in a panel of their own)
    flags: reading ? [] : flagsOf(meta).map(({ page, label, name }) => ({ page, label, name })),
    marked: marked.slice(0, MARKED).map((n) => ({ page: n, label: nums.name(n) })),
    outline: outlineRows(outline, (n) => nums.name(n)),
    here: lineAt(firstLines(outline), page),
    shelf: meta.shelf ?? null,
    section: meta.section || "",
    sections: sectionsOf(app.metas, meta.shelf),
    look: { ...meta.look },
    paper: meta.paper || sheet || app.libraryPaper,
    ownPaper: !!meta.paper,
    sheet: sheet?.type ?? null,
    fileName: meta.fileName || "",
    size: meta.size,
  };
}

export function shelfView(app: App, id: string | null, label: string): ShelfView {
  const shelf = app.shelves.find((s) => s.id === id);
  if (!shelf) return { id: null, name: label || "On no shelf", sections: [], books: [] };
  const nameOf = (other: string) => app.shelves.find((s) => s.id === other)?.name || "";
  return {
    id,
    name: shelf.name,
    sections: sectionsOf(app.metas, id),
    books: [...app.metas].sort(byTitle).map((m) => ({
      id: m.id,
      title: m.title,
      on: m.shelf === id,
      other: m.shelf && m.shelf !== id ? nameOf(m.shelf) : "",
    })),
  };
}

export const settingsView = (app: App, part: SettingsPart): SettingsView => ({
  part,
  paper: app.libraryPaper,
  sounds: app.sounds.enabled,
  wears: app.livingWear,
  strong: app.strongThrough,
  binding: defaultBinding(),
  hasBooks: app.metas.length > 0,
});
