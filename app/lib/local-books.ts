// What only this browser knows of a book: where you are in it, where it stands on your shelves, how it looks to you, and
// what was measured on its pages. It is kept in localStorage, and never goes to the server.

import { fromOf, pageOf, spreadOf, startOf } from "../engine/leaves.ts";
import type { BookMeta, BookSource, Look } from "../engine/types.ts";
import type { Bookmark } from "./bookmarks";
import type { ServerBook } from "./queries";

/** The fields of a book that are kept here. */
const FIELDS = [
  // where you are
  "openedAt",
  "spread",
  "side",
  "near",
  "turns",
  "handled",
  // the numbers of its pages: found on them, and said by you
  "nums",
  "own",
  // which page lies on which leaf, and how it was found
  "from",
  "cut",
  "coverV",
  // measured on its pages
  "pageTone",
  "toneV",
  "inner",
  // your shelves, your paper, your binding
  "shelf",
  "shelfName",
  "section",
  "order",
  "paper",
  "look",
] as const satisfies (keyof BookMeta)[];
type Field = (typeof FIELDS)[number];

const COLOUR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
export const isColour = (value: unknown): value is string =>
  typeof value === "string" && COLOUR.test(value);
/** What else a look can say */
const WORDS: Record<string, unknown[]> = {
  spineStyle: ["serif", "mono", "sans"],
  motif: ["rings", "grid", "waves", "stack", "orbit"],
  material: ["cloth", "leather"],
};

/**
 * A look from localStorage or from a backup, where anyone can have written anything: its colours end up in the page's
 * styles. Only what a look can have, or null when it is none.
 */
export function safeLook(value: unknown): Look | null {
  if (!value || typeof value !== "object") return null;
  const look = value as Record<string, unknown>;
  const { cloth, ink, accent, coverMode, type } = look;
  if (!isColour(cloth) || !isColour(ink) || !isColour(accent)) return null;
  if (coverMode !== "image" && coverMode !== "cloth") return null;
  const more = Object.entries(WORDS).filter(([key, words]) => words.includes(look[key]));
  return {
    cloth,
    ink,
    accent,
    coverMode,
    ...(typeof type === "number" ? { type } : {}),
    ...Object.fromEntries(more.map(([key]) => [key, look[key]])),
  };
}

/** null: the server says something, but here there is nothing */
export type LocalBook = { [F in Field]?: BookMeta[F] | null } & {
  /** `text.at`: spread → the word it was first at */
  textAt?: BookSource["at"] | null;
};

const keyOf = (id: string) => `folio.book.${id}`;
/** What the book says itself when it is opened again: first to go when there is no room. */
const FOUND_AGAIN = ["nums", "handled"] as const;

export function loadLocal(id: string): LocalBook {
  try {
    const local: unknown = JSON.parse(localStorage.getItem(keyOf(id)) ?? "{}");
    return local && typeof local === "object" && !Array.isArray(local) ? local : {};
  } catch {
    return {};
  }
}

/** Change some of it. `undefined` takes a field away. */
export function saveLocal(id: string, patch: LocalBook) {
  keep(id, { ...loadLocal(id), ...patch });
}

/** Keep exactly this. */
export function replaceLocal(id: string, local: LocalBook) {
  keep(id, local);
}

function keep(id: string, local: LocalBook) {
  const small = { ...local };
  for (const field of FOUND_AGAIN) delete small[field];
  for (const what of [local, small]) {
    try {
      const json = JSON.stringify(what);
      if (json === "{}") localStorage.removeItem(keyOf(id));
      else localStorage.setItem(keyOf(id), json);
      return;
    } catch (error) {
      if (what === small) console.warn("This browser has no room for where you are.", error);
    }
  }
}

/** Books that someone took off the shelf leave nothing here. `ids`: those that are there. */
export function forgetOthers(ids: ReadonlySet<string>) {
  try {
    const all = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? "");
    const start = keyOf("");
    for (const key of all)
      if (key.startsWith(start) && !ids.has(key.slice(start.length))) localStorage.removeItem(key);
  } catch {
    // (not every browser lets the page keep something)
  }
}

/** Without the fields that have nothing in them: the engine asks whether one is there. */
function bare<T extends object>(value: T) {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null && v !== undefined));
}

/** A book as the engine has it: the server's, and on top of it what is kept here. */
export function mergeBook(book: ServerBook, local: LocalBook): BookMeta {
  const { insertedAt, look, text, rtl, uploaderId: _, ...rest } = book;
  const { textAt, ...mine } = local;
  if (mine.look) mine.look = safeLook(mine.look) ?? undefined;
  if (mine.pageTone && !isColour(mine.pageTone)) delete mine.pageTone;
  const meta = {
    ...bare(rest),
    look: bare(look) as Look,
    addedAt: Date.parse(insertedAt),
    openedAt: 0,
    ...(rtl ? { rtl } : {}),
  } as BookMeta;
  if (text) {
    meta.text = {
      ...bare(text),
      ...(text.choice ? { choice: bare(text.choice) } : {}),
      ...(textAt ? { at: textAt } : {}),
    } as BookSource;
  }
  for (const field of FIELDS) {
    if (mine[field] === undefined) continue;
    if (mine[field] === null) delete meta[field];
    else Object.assign(meta, { [field]: mine[field] });
  }
  meta.spread ??= startOf(meta);
  meta.openedAt ??= 0;
  return meta;
}

const same = (a: unknown, b: unknown) =>
  a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * What of the engine's book has to be kept here, because the server's says something else or nothing. Without the
 * server's: all of it.
 */
export function localOf(meta: BookMeta, book?: ServerBook): LocalBook {
  const plain: Partial<BookMeta> = book ? mergeBook(book, {}) : {};
  const local: Record<string, unknown> = {};
  for (const field of FIELDS)
    if (!same(meta[field], plain[field])) local[field] = meta[field] ?? null;
  if (meta.text?.at && Object.keys(meta.text.at).length) local.textAt = meta.text.at;
  return local;
}

// ------------------------------------------------------------------ bookmarks: by page there, by spread here
/** The page that a bookmark on spread `s` has on the server. */
export const pageOfFlag = (meta: Pick<BookMeta, "from" | "pages">, s: number) =>
  pageOf(fromOf(meta), meta.pages, s);

/** Put the server's bookmarks on the leaves as they lie here. Two on one spread are one flag. */
export function withBookmarks(meta: BookMeta, bookmarks: Bookmark[]) {
  const names: Record<number, string> = {};
  const spreads = new Set<number>();
  for (const { page, name } of bookmarks) {
    const s = spreadOf(fromOf(meta), page);
    spreads.add(s);
    if (name) names[s] ??= name;
  }
  meta.bookmarks = [...spreads].sort((a, b) => a - b);
  if (Object.keys(names).length) meta.flagNames = names;
  else delete meta.flagNames;
}

/** And back again. */
export const bookmarksOf = (
  meta: Pick<BookMeta, "from" | "pages" | "bookmarks" | "flagNames">,
): Bookmark[] =>
  (meta.bookmarks ?? []).map((s) => ({
    page: pageOfFlag(meta, s),
    name: meta.flagNames?.[s] || null,
  }));
