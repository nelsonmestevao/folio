// A person's notes: the outbox and the bookmarks, with the browser's own storage and locks, and the server.

import type { Bookmark, BookmarkDeps, BookmarkStore, Waiting } from "./bookmarks";
import { createBookmarks } from "./bookmarks";
import { bytesOf, clean, MAX_PAGE_BYTES } from "./marks";
import { sentenceOf } from "./messages";
import type { Entry, Failure, Key, Locks, OutboxDeps, OutboxStore, Server } from "./outbox";
import { createOutbox } from "./outbox";
import { dataOf, ServerError } from "./queries";
import {
  type AshRpcError,
  buildCSRFHeaders,
  deleteBookmark,
  importNotes,
  listAllBookmarks,
  listBookmarks,
  listMarks,
  putBookmark,
  putMark,
} from "./rpc";
import type { Stroke } from "./strokes";

// ------------------------------------------------------------------ the server
/** What an answer without data means for something that waits. */
export function failureOf(errors: AshRpcError[]): Failure {
  const [first] = errors;
  const status = first?.details?.statusCode as number | undefined;
  if (!first || first.type === "internal_error") return { ok: false, why: "later", odd: true };
  if (status === 401 || status === 403 || first.type === "forbidden")
    return { ok: false, why: "signed-out" };
  // (there was an answer: the server is there, and may well take the others)
  if (first.type === "network_error" && ![400, 413, 422].includes(status ?? 0))
    return { ok: false, why: "later", odd: true };
  return {
    ok: false,
    why: "refused",
    message: status === 413 ? "They are too large." : sentenceOf(first),
    bookGone: errors.some((e) =>
      e.fields.some((field) => field === "bookId" || field === "book_id"),
    ),
  };
}

/** A lost connection throws, and a server that hangs must not hold up the notes for good. */
const asking = () => ({
  headers: buildCSRFHeaders(),
  fetchOptions: { signal: AbortSignal.timeout(90_000) },
});
/** No answer. One that took too long says little of the others, which may be smaller. */
const unanswered = (error: unknown): Failure => ({
  ok: false,
  why: "later",
  ...(error instanceof Error && error.name === "TimeoutError" ? { odd: true } : {}),
});

type Answer = { success: true } | { success: false; errors: AshRpcError[] };
/** What came back, or what it means that nothing did */
async function ask<T extends Answer>(asked: Promise<T>) {
  try {
    const result = await asked;
    if (result.success)
      return { ok: true as const, result: result as Extract<T, { success: true }> };
    return { ok: false as const, errors: result.errors, failure: failureOf(result.errors) };
  } catch (error) {
    return { ok: false as const, errors: [], failure: unanswered(error) };
  }
}

export const notesServer: Server = {
  async list(bookId, page) {
    const answer = await ask(
      listMarks({
        input: { bookId },
        fields: ["page", "strokes", "version"],
        ...(page === undefined ? {} : { filter: { page: { eq: page } } }),
        ...asking(),
      }),
    );
    if (!answer.ok) return answer.failure;
    const pages = answer.result.data.map((m) => ({ ...m, strokes: m.strokes as Stroke[] }));
    return { ok: true, pages };
  },
  async save(bookId, page, strokes, baseVersion) {
    const input = { bookId, page, strokes, baseVersion, knowsTyped: true, knowsLines: true };
    const answer = await ask(putMark({ input, fields: ["version"], ...asking() }));
    if (answer.ok) return { ok: true, version: answer.result.data.version };
    if (answer.errors.some((e) => e.type === "conflict")) return { ok: false, why: "conflict" };
    return answer.failure;
  },
};

export const bookmarksServer: BookmarkDeps["server"] = {
  async list(bookId) {
    const answer = await ask(
      listBookmarks({ input: { bookId }, fields: ["page", "name"], ...asking() }),
    );
    return answer.ok ? { ok: true, bookmarks: answer.result.data } : answer.failure;
  },
  async listAll() {
    const answer = await ask(listAllBookmarks({ fields: ["bookId", "page", "name"], ...asking() }));
    return answer.ok ? { ok: true, bookmarks: answer.result.data } : answer.failure;
  },
  async put(bookId, page, name) {
    const input = { bookId, page, ...(name ? { name } : {}) };
    const answer = await ask(putBookmark({ input, fields: ["page"], ...asking() }));
    return answer.ok ? { ok: true } : answer.failure;
  },
  async remove(bookId, page) {
    const answer = await ask(deleteBookmark({ input: { bookId, page }, ...asking() }));
    return answer.ok ? { ok: true } : answer.failure;
  },
};

// ------------------------------------------------------------------ a backup's notes
type PageOf = { page: number; strokes: Stroke[] };
/** The server takes about 6 MB and 400 of each at once. */
const MOST = 400;

/** The reader may need to move these marks to a new layout before we send them. */
export function marksFromBackup(entries: unknown, pages: number) {
  const marks = new Map<number, Stroke[]>();
  if (!Array.isArray(entries)) return marks;
  for (const entry of entries) {
    if (!Array.isArray(entry)) continue;
    const [page, strokes] = entry;
    if (!Number.isInteger(page) || page < 1 || page > pages || !Array.isArray(strokes)) continue;
    const kept = clean(strokes);
    if (kept.length) marks.set(page, kept);
  }
  return marks;
}

/** A page that the server would never take: it is too large on its own. */
export const tooFull = ({ strokes }: PageOf) => bytesOf(clean(strokes)) > MAX_PAGE_BYTES;

/** Notes in parts that the server takes. A page that is too full is in none of them. */
export function importParts(marks: PageOf[], bookmarks: Bookmark[]) {
  const parts: { marks: PageOf[]; bookmarks: Bookmark[] }[] = [];
  let room = 0;
  for (const { page, strokes } of marks) {
    const mark = { page, strokes: clean(strokes) };
    const size = bytesOf(mark.strokes);
    if (!mark.strokes.length || size > MAX_PAGE_BYTES) continue;
    if (size > room || parts.at(-1)!.marks.length === MOST) {
      parts.push({ marks: [], bookmarks: [] });
      room = MAX_PAGE_BYTES;
    }
    parts.at(-1)!.marks.push(mark);
    room -= size;
  }
  for (let i = 0; i * MOST < bookmarks.length; i++) {
    parts[i] ??= { marks: [], bookmarks: [] };
    parts[i]!.bookmarks = bookmarks.slice(i * MOST, (i + 1) * MOST);
  }
  return parts;
}

/** Add a backup's notes to a book: strokes where a page has none, and bookmarks. Sending it twice does no harm. */
export async function sendImport(bookId: string, marks: PageOf[], bookmarks: Bookmark[]) {
  for (const part of importParts(marks, bookmarks)) {
    const send = () => dataOf(importNotes({ input: { bookId, ...part }, ...asking() }));
    await send().catch((error) => {
      if (error instanceof ServerError && error.status !== 0 && error.status < 500) throw error;
      return send();
    });
  }
}

// ------------------------------------------------------------------ the browser
const request = <T>(asked: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    asked.onsuccess = () => resolve(asked.result);
    asked.onerror = () => reject(asked.error);
  });

// (async: where there is none, or it is forbidden, `open` throws)
async function openDb(): Promise<IDBDatabase> {
  const asked = indexedDB.open("folio-notes", 1);
  asked.onupgradeneeded = () => {
    asked.result.createObjectStore("marks", { keyPath: ["userId", "bookId", "page", "tab"] });
    asked.result.createObjectStore("bookmarks", { keyPath: ["userId", "bookId", "page"] });
  };
  return request(asked);
}

/**
 * The notes that wait, in IndexedDB. Once it is open, a write begins in the same moment that it is asked for: a page that
 * is about to close gets no other. A browser can also leave them without any answer: after `limit` ms that is an error, so
 * that the notes still come and go.
 */
export function openStores(limit = 10_000): { marks: OutboxStore; bookmarks: BookmarkStore } {
  let db: IDBDatabase | null = null;
  const opening = openDb().then((opened) => (db = opened));
  opening.catch(() => {}); // (each use says so itself)

  let stuck = false; // (then it is not waited for as long again)
  async function inTime<T>(work: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => {
          stuck = true;
          reject(new Error("The browser's storage does not answer."));
        },
        stuck ? limit / 20 : limit,
      );
    });
    work.then(
      () => (stuck = false),
      () => {},
    );
    return Promise.race([work, late]).finally(() => clearTimeout(timer));
  }

  function use<T>(
    name: "marks" | "bookmarks",
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => IDBRequest<T> | void,
  ): Promise<T> {
    const begin = (at: IDBDatabase) =>
      new Promise<T>((resolve, reject) => {
        const t = at.transaction(name, mode);
        const asked = work(t.objectStore(name));
        // (written even if the page is closed the next moment. Not when an answer is awaited: more may follow it.)
        if (mode === "readwrite" && !asked) t.commit?.();
        t.oncomplete = () => resolve(asked?.result as T);
        t.onabort = t.onerror = () => reject(t.error);
      });
    return inTime(db ? begin(db) : opening.then(begin));
  }

  const idOf = ({ userId, bookId, page, tab }: Key) => [userId, bookId, page, tab];
  return {
    marks: {
      keys: async () => {
        const all = await use("marks", "readonly", (s) => s.getAllKeys());
        return (all as [string, string, number, string][]).map(([userId, bookId, page, tab]) => ({
          userId,
          bookId,
          page,
          tab,
        }));
      },
      get: (key) => use<Entry | undefined>("marks", "readonly", (s) => s.get(idOf(key))),
      write: (puts, gone) =>
        use<void>("marks", "readwrite", (s) => {
          for (const key of gone) s.delete(idOf(key));
          for (const entry of puts) s.put(entry);
        }),
    },
    bookmarks: {
      all: () => use<Waiting[]>("bookmarks", "readonly", (s) => s.getAll()),
      put: (w) => use<void>("bookmarks", "readwrite", (s) => void s.put(w)),
      remove: async (w) => {
        await use<Waiting | undefined>("bookmarks", "readwrite", (s) => {
          const id = [w.userId, w.bookId, w.page];
          const asked: IDBRequest<Waiting | undefined> = s.get(id);
          asked.onsuccess = () => asked.result?.stamp === w.stamp && s.delete(id);
          return asked;
        });
      },
    },
  };
}

/** Web Locks. Where there are none (only without HTTPS), a tab knows nothing of the others, and the versions decide. */
const locks: Locks = {
  hold: (name) => void navigator.locks?.request(name, () => new Promise(() => {})),
  run: async (name, work) => (navigator.locks ? navigator.locks.request(name, work) : work()),
  ifFree: async (name, work) => {
    if (!navigator.locks) return work();
    await navigator.locks.request(name, { ifAvailable: true }, (lock) =>
      lock ? work() : undefined,
    );
  },
};

/**
 * How many changes wait in this browser, whoever made them: for when nobody is signed in. Only the number, since the next
 * person here may be another. Marks in a book that is gone wait for nothing.
 */
export async function countLeft({ marks, bookmarks }: ReturnType<typeof openStores>) {
  const [keys, waiting] = await Promise.all([marks.keys(), bookmarks.all()]);
  const entries = await Promise.all(keys.map((key) => marks.get(key)));
  const pages = entries.flatMap((e) =>
    e && !e.bookGone ? [JSON.stringify([e.userId, e.bookId, e.page])] : [],
  );
  return new Set(pages).size + waiting.length;
}

export type Told = Pick<
  OutboxDeps,
  "onPage" | "onRefused" | "onSignedOut" | "onUnsafe" | "onChange"
> & {
  onBookmarkRefused(why: string, bookId: string): void;
};

/** The notes of whoever `user` says is signed in. They go out now, on every change, and whenever there is hope again. */
export function openNotes(user: () => string | null, told: Told) {
  const stores = openStores();
  const later = (work: () => void, ms: number) => {
    const timer = setTimeout(work, ms);
    return () => clearTimeout(timer);
  };
  const outbox = createOutbox({
    ...told,
    tab: crypto.randomUUID?.() ?? Math.random().toString(36).slice(2),
    store: stores.marks,
    locks,
    server: notesServer,
    user,
    later,
  });
  const bookmarks = createBookmarks({
    ...told,
    onRefused: told.onBookmarkRefused,
    store: stores.bookmarks,
    run: locks.run,
    server: bookmarksServer,
    user,
    later,
  });

  const flush = () => {
    void outbox.flush();
    void bookmarks.flush();
  };
  addEventListener("online", flush);
  addEventListener("focus", flush);
  document.addEventListener("visibilitychange", () => document.hidden || flush());
  flush();
  return { outbox, bookmarks };
}
export type Notes = ReturnType<typeof openNotes>;
