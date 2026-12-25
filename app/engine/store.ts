// Where the engine's books come from. The books and their files are on the server, and everyone sees the same ones; what
// only this browser knows of a book is laid over them (lib/local-books.ts). The answers are kept in the query client,
// which React has too.

import { QueryObserver } from "@tanstack/query-core";

import type { Bookmark } from "../lib/bookmarks.ts";
import {
  forgetOthers,
  loadLocal,
  localOf,
  mergeBook,
  pageOfFlag,
  replaceLocal,
  withBookmarks,
} from "../lib/local-books.ts";
import { removeBook, renameBook } from "../lib/mutations.ts";
import type { Notes, Told } from "../lib/notes.ts";
import { countLeft, openNotes, openStores, sendImport } from "../lib/notes.ts";
import type { ServerBook } from "../lib/queries.ts";
import { booksQuery, fileQuery, keys, meQuery, outlineQuery, ServerError } from "../lib/queries.ts";
import { queryClient } from "../lib/query-client.ts";
import { mapFrom, mapToJson, uploadBook, UploadError } from "../lib/upload.ts";
import { fromOf, spreadOf } from "./leaves.ts";
import { drop } from "./pagestore.ts";
import { drop as dropText } from "./textstore.ts";
import type { BookMeta, MadeFrom, Marks, Stroke } from "./types.ts";

/** A book's files: the PDF, and for a book made from a text what it was made from. */
export type FileRecord = { blob: Blob } & (
  Source | { src?: undefined; srcName?: undefined; map?: undefined }
);
/** (A map that can't be read is as good as none. The text still says which book it is.) */
type Source = Omit<MadeFrom, "map"> & { map: MadeFrom["map"] | null };

// ------------------------------------------------------------------ books
/** The books as the server has them, and as the engine does: each stays one object for the whole visit. */
let there = new Map<string, ServerBook>();
const books = new Map<string, BookMeta>();
/** When books were added here that no list has had yet: the last one may be older, or the next may not come. */
const added = new Map<string, number>();
/** What the last lists brought that nobody was told yet */
const news = { moved: false, renamed: new Set<BookMeta>(), rights: false };

/** Take in a list from the server. What this browser keeps of a book is read only once: from then on the engine has it. */
function take(list: ServerBook[]) {
  const asOf = queryClient.getQueryState(keys.books)?.dataUpdatedAt ?? 0;
  const first = !there.size;
  there = new Map(list.map((book) => [book.id, book]));
  for (const [id, when] of added) if (there.has(id) || when < asOf) added.delete(id);
  if (first && list.length) forgetOthers(new Set([...there.keys(), ...added.keys()]));
  for (const id of books.keys())
    if (!there.has(id) && !added.has(id)) {
      books.delete(id);
      news.moved = true;
    }
  for (const book of list) {
    const meta = books.get(book.id);
    if (!meta) {
      books.set(book.id, mergeBook(book, loadLocal(book.id)));
      news.moved = true;
      continue;
    }
    const { title, author, canEdit, markedPages, bookmarkCount, fingerprint } = book;
    if (meta.title !== title || meta.author !== author) news.renamed.add(meta);
    if (!!meta.canEdit !== canEdit) news.rights = true;
    Object.assign(meta, { title, author, canEdit, markedPages, bookmarkCount, fingerprint });
  }
}

/** Every book. The server is asked only if it has not been yet: `watchBooks` tells what is new. */
export async function listBooks(): Promise<BookMeta[]> {
  take(await queryClient.ensureQueryData(booksQuery));
  news.moved = false; // (whoever asks for them all sees that)
  return [...there.keys(), ...added.keys()].map((id) => books.get(id)!);
}

/**
 * Keep the list up to date, as you come back to the page or to the network, and every few seconds while there is no answer. moved: there are new books, or some are gone;
 * renamed: these have another title or author; rights: another one may be yours to change now, or no longer.
 */
export type BookNews = { moved: boolean; renamed: BookMeta[]; rights: boolean };
export function watchBooks(tell: (what: BookNews) => void) {
  const observer = new QueryObserver(queryClient, {
    ...booksQuery,
    refetchOnMount: false,
    refetchInterval: ({ state }) => state.status === "error" && 5_000,
    notifyOnChangeProps: ["data"],
  });
  return observer.subscribe(({ data }) => {
    if (!data) return;
    take(data);
    const { moved, rights } = news;
    const renamed = [...news.renamed];
    news.moved = news.rights = false;
    news.renamed.clear();
    if (moved || renamed.length || rights) tell({ moved, renamed, rights });
  });
}

/** Ask for the list again, now. */
async function refresh() {
  // (one that is on its way may have been asked for too early)
  await queryClient.cancelQueries({ queryKey: keys.books });
  take(await queryClient.fetchQuery(booksQuery));
}

/** Who added a book. A new one that no list has had yet is yours. */
export const addedBy = (id: string) => there.get(id)?.uploaderId ?? (added.has(id) ? me() : null);

/** Keep what only this browser knows of a book. */
export async function putBook(book: BookMeta) {
  if (there.has(book.id) || added.has(book.id))
    replaceLocal(book.id, localOf(book, there.get(book.id)));
}

/** … of several. */
export async function putBooks(all: BookMeta[]) {
  for (const book of all) await putBook(book);
}

/** Another title or author, for everyone. */
export const rename = (book: BookMeta, names: { title: string; author: string }) =>
  renameBook(book.id, names);

/**
 * Send a book to the server. made: { src, srcName, map }, for a book made from a text. → the book as it stands on the
 * shelf, and whether the same file was `known` there already.
 */
export async function addBook(
  book: BookMeta,
  pdf: Blob,
  cover: Blob | null | undefined,
  made: Source | null = null,
  step?: (share: number) => void,
): Promise<{ meta: BookMeta; known: boolean }> {
  const files = {
    pdf,
    cover,
    source: made?.src,
    map: made?.map && new Blob([mapToJson(made.map)], { type: "application/json" }),
  };
  const { id, known } = await uploadBook(book, files, step);
  if (known) {
    // (the server's book: someone else may have added it, with other pages than the ones in `book`)
    if (!books.has(id))
      await refresh().catch((error) => {
        console.warn("list of books", error);
        throw new UploadError("The list of books could not be read.", 0);
      });
    const meta = books.get(id);
    if (!meta) throw new UploadError("Someone has just taken it off the shelf.", 404);
    return { meta, known };
  }
  // (from here on it has the server's id: what this browser knows of it is kept under that)
  Object.assign(book, { id, canEdit: true });
  books.set(id, book);
  added.set(id, Date.now());
  await refresh().catch((error) => console.warn("list of books", error)); // (it stays as it is here)
  await putBook(book);
  return { meta: book, known };
}

/** Take a book off the shelf, for everyone. */
export async function deleteBook(id: string) {
  await removeBook(id);
  books.delete(id);
  there.delete(id);
  added.delete(id);
  replaceLocal(id, {});
  void drop(id);
  void dropText(id);
}

// ------------------------------------------------------------------ files
const file = (id: string, name: "pdf" | "cover" | "source" | "map") =>
  queryClient.fetchQuery(fileQuery(id, name));

export const getFile = (id: string) => file(id, "pdf");
export const getCover = (id: string) => file(id, "cover");
export const getOutline = (id: string) => queryClient.fetchQuery(outlineQuery(id));

/** The PDF with what it was made from, if it was made from a text. */
export async function getMade(id: string): Promise<FileRecord | null> {
  const blob = await getFile(id);
  if (!blob) return null;
  const book = books.get(id);
  if (!book?.text) return { blob };
  const [src, json] = await Promise.all([file(id, "source"), file(id, "map")]);
  const map = json && mapFrom(await json.text());
  return src ? { blob, src, srcName: book.fileName, map } : { blob };
}

// ------------------------------------------------------------------ your notes
/** Ask the browser not to throw away what waits here to be sent. */
export async function persist() {
  try {
    if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist();
  } catch {
    // not every browser can promise it
  }
  return false;
}

let told: Told;
let notes: Notes | null = null;
let stores: ReturnType<typeof openStores> | null = null;
let left = 0; // what waits here while nobody is signed in

/**
 * Who is signed in, null for nobody, and undefined while the server has not said. (What the last answer said: a session
 * that has ended since shows when something is sent.)
 */
export function me() {
  const person = queryClient.getQueryData(meQuery.queryKey);
  return person === undefined ? undefined : (person?.id ?? null);
}

/**
 * Ask who is signed in, and send what still waits here. `tell`: what becomes of it. Without an answer it is asked again,
 * and `late` is called once there is one.
 */
export function openNotebook(tell: Told, late: () => void) {
  told = tell;
  let failed = false;
  const observer = new QueryObserver(queryClient, {
    ...meQuery,
    refetchInterval: ({ state }) => state.status === "error" && 10_000,
  });
  const hear = ({
    data,
    isError,
  }: {
    data: { id: string } | null | undefined;
    isError: boolean;
  }) => {
    if (isError) failed = true; // (account-menu.tsx says so)
    if (data === undefined) return;
    notebook();
    if (data === null) void countNotes();
    if (failed) late();
    failed = false;
  };
  observer.subscribe(hear);
  hear(observer.getCurrentResult()); // (the account in the bar may have asked first: that answer is not told again)
  // (another tab may have left some, or sent them)
  addEventListener("focus", () => me() === null && void countNotes());
}

/** Nobody is signed in: do changes wait here all the same? They go out once whoever made them signs in. */
async function countNotes() {
  stores ??= openStores();
  left = await countLeft(stores).catch((error) => {
    console.warn("notes that wait", error); // (a browser that keeps nothing has none)
    return 0;
  });
  told.onChange();
}

/** … once that is known. Throws when the server doesn't say: that is not the same as nobody. */
export async function whoAmI() {
  await queryClient.fetchQuery(meQuery);
  notebook();
  return me() ?? null;
}

/** Your notes. There are none while nobody is signed in. */
function notebook() {
  if (!notes && me()) notes = openNotes(() => me() ?? null, told);
  return notes;
}

const notLoaded = (what: string, why: string) =>
  new ServerError(`Your ${what} could not be loaded.`, why === "signed-out" ? 401 : 0);

/** Your marks in a book, by page: the server's, with what waits here. Throws when the server doesn't say. */
export async function getMarks(id: string): Promise<Marks> {
  await whoAmI();
  const outbox = notebook()?.outbox;
  if (!outbox) return new Map();
  const answer = await outbox.open(id);
  if (answer !== "ok" && !outbox.knows(id)) throw notLoaded("marks", answer);
  return marksNow(id);
}

/** … as they are here at this moment, once they were asked for. (New lists: ink.ts draws on in them.) */
export function marksNow(id: string): Marks {
  const outbox = notes?.outbox;
  if (!outbox) return new Map();
  return new Map(
    [...outbox.shown(id)].flatMap(([page, all]): [number, Stroke[]][] =>
      all.length ? [[page, [...all]]] : [],
    ),
  );
}

/** A page's marks are now these. They are kept here until the server has them. */
export function putMarks(id: string, page: number, strokes: Stroke[]) {
  const who = me();
  if (who) notebook()!.outbox.enqueue(who, id, page, strokes);
}

/** How many pages of each book carry marks of yours. */
export function countMarks() {
  const outbox = notebook()?.outbox;
  const out = new Map<string, number>();
  for (const { id, markedPages } of books.values()) {
    const n = outbox?.knows(id)
      ? [...outbox.shown(id).values()].filter((all) => all.length).length
      : (markedPages ?? 0);
    if (n) out.set(id, n);
  }
  return out;
}

/** Put your bookmarks on a book, as the server has them and with what waits here. */
export async function loadBookmarks(book: BookMeta) {
  await whoAmI();
  const bookmarks = notebook()?.bookmarks;
  if (!bookmarks) return;
  const answer = await bookmarks.open(book.id);
  if (answer !== "ok" && !bookmarks.knows(book.id)) throw notLoaded("bookmarks", answer);
  withBookmarks(book, bookmarks.shown(book.id));
}

/** … on all of them, with one question to the server. → the books that have some */
export async function loadAllBookmarks() {
  await whoAmI();
  const bookmarks = notebook()?.bookmarks;
  if (!bookmarks) return [];
  const answer = await bookmarks.openAll();
  if (answer !== "ok") throw notLoaded("bookmarks", answer);
  for (const book of books.values()) withBookmarks(book, bookmarks.shown(book.id));
  return [...books.values()].filter((book) => book.bookmarks?.length);
}

/** Are your bookmarks in this book known? Before that, none can be changed: it could have a name already. */
export const knowsBookmarks = (book: BookMeta) => !!notes?.bookmarks.knows(book.id);

/** Its pages lie on other leaves now: so do the bookmarks. */
export function layBookmarks(book: BookMeta) {
  const bookmarks = notes?.bookmarks;
  if (bookmarks?.knows(book.id)) withBookmarks(book, bookmarks.shown(book.id));
}

/** Put a bookmark on spread s, or take away every one that is there. */
export function setBookmark(book: BookMeta, s: number, on: boolean) {
  const who = me();
  const bookmarks = notebook()?.bookmarks;
  if (!who || !bookmarks?.knows(book.id)) return;
  const its = flagsAt(book, s);
  if (on) bookmarks.put(who, book.id, pageOfFlag(book, s), null);
  else for (const page of its) bookmarks.remove(who, book.id, page);
  withBookmarks(book, bookmarks.shown(book.id));
}

/** Give the bookmark on spread s a name, or none. */
export function nameBookmark(book: BookMeta, s: number, name: string | null) {
  const who = me();
  const bookmarks = notebook()?.bookmarks;
  if (!who || !bookmarks?.knows(book.id)) return;
  for (const page of flagsAt(book, s)) bookmarks.put(who, book.id, page, name);
  withBookmarks(book, bookmarks.shown(book.id));
}

/** The pages with a bookmark that lies on spread s: it can be both. */
const flagsAt = (book: BookMeta, s: number) =>
  notebook()!
    .bookmarks.shown(book.id)
    .map(({ page }) => page)
    .filter((page) => spreadOf(fromOf(book), page) === s);

/** What of your notes waits here, and what the server will not take. */
export const notesStatus = () => ({
  /** While nobody is signed in: how many changes wait here, of anyone */
  left: notes ? 0 : left,
  marks: notes?.outbox.status(),
  bookmarks: notes?.bookmarks.status(),
});

/** Try again now. */
export function sendNotes() {
  const mine = notebook();
  void mine?.outbox.flush();
  void mine?.bookmarks.flush();
}

/** You know of it. Marks go only when their book is gone (outbox.ts). */
export function dropNote(what: "marks" | "bookmark", bookId: string, page: number) {
  if (what === "marks") void notes?.outbox.forget(bookId, page);
  else notes?.bookmarks.forget(bookId, page);
}

/** Add notes from a backup: strokes to pages without any, and bookmarks. */
export async function addNotes(
  book: BookMeta,
  marks: { page: number; strokes: Stroke[] }[],
  bookmarks: Bookmark[],
) {
  // (what was drawn here goes first: a page that has strokes keeps them)
  await notebook()?.outbox.flush();
  await sendImport(book.id, marks, bookmarks);
  await loadBookmarks(book);
  await getMarks(book.id);
}
