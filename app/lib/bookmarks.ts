// Bookmarks on their way to the server. Like strokes (outbox.ts) they wait in the browser until the server has them, but
// there is nothing to join: the last change of a page's bookmark is the one that counts.

import type { Failure, Refused, Status } from "./outbox";

export type Bookmark = { page: number; name: string | null };
/** A change that the server doesn't have yet. */
export type Waiting = {
  userId: string;
  bookId: string;
  page: number;
  name: string | null;
  /** The bookmark is taken away */
  gone: boolean;
  /** Tells this change from a later one of the same page */
  stamp: string;
};

export type BookmarkStore = {
  all(): Promise<Waiting[]>;
  /** In place of an earlier change of the same page */
  put(waiting: Waiting): Promise<void>;
  /** Only if no later change has taken its place */
  remove(waiting: Waiting): Promise<void>;
};

export type BookmarkDeps = {
  store: BookmarkStore;
  /** With a lock, so two tabs don't send at once */
  run<T>(name: string, work: () => Promise<T>): Promise<T>;
  server: {
    list(bookId: string): Promise<{ ok: true; bookmarks: Bookmark[] } | Failure>;
    /** Those of every book */
    listAll(): Promise<{ ok: true; bookmarks: (Bookmark & { bookId: string })[] } | Failure>;
    put(bookId: string, page: number, name: string | null): Promise<{ ok: true } | Failure>;
    remove(bookId: string, page: number): Promise<{ ok: true } | Failure>;
  };
  user(): string | null;
  later(work: () => void, ms: number): () => void;
  onRefused(why: string, bookId: string): void;
  onSignedOut(): void;
  onUnsafe(error: unknown): void;
  /** `status` may say something else now. */
  onChange(): void;
};

const RETRY = 10_000;

export function createBookmarks(deps: BookmarkDeps) {
  const known = new Map<string, Map<number, Bookmark>>(); // on the server, by person and book
  const readAll = new Set<string>(); // the people whose books were all read
  const waiting = new Map<string, Waiting>(); // on the way, by person, book and page
  const mine = new WeakSet<Waiting>(); // made in this tab
  // Not written down in the browser, or not yet, and the change that it would have replaced there
  const unwritten = new Map<Waiting, Waiting | undefined>();
  const refused = new Map<string, Refused & { userId: string }>(); // (they are gone: this is only to tell of them)
  let trouble: Status["trouble"] = null;
  let last: Promise<unknown> = Promise.resolve();
  let running: Promise<void> | null = null;
  let again = false;
  let callOff: (() => void) | null = null;

  const idOf = (w: Pick<Waiting, "userId" | "bookId" | "page">) =>
    `${w.userId}/${w.bookId}/${w.page}`;

  /** One thing after another: a list that was asked for before a change must not come in after it. */
  function turn<T>(work: () => Promise<T>): Promise<T> {
    const next = last.then(work);
    last = next.catch(() => {});
    return next;
  }

  /** The server has this change now. */
  function arrived({ userId, bookId, page, name, gone }: Waiting) {
    const id = `${userId}/${bookId}`;
    if (readAll.has(userId) && !known.has(id)) known.set(id, new Map());
    const pages = known.get(id);
    if (gone) pages?.delete(page);
    else pages?.set(page, { page, name });
  }

  /**
   * Take in what earlier visits and other tabs left. A change that is no longer written down was sent by another tab, or
   * a newer one took its place: sent from here too, it would undo what came after it. False: the browser doesn't say.
   */
  async function refresh() {
    const before = [...waiting.values()];
    const all = await deps.store.all().catch(() => null);
    if (!all) return false;
    const kept = new Map(all.map((w) => [idOf(w), w]));
    for (const w of before) {
      const id = idOf(w);
      if (waiting.get(id) !== w || unwritten.has(w) || kept.get(id)?.stamp === w.stamp) continue;
      arrived(w);
      waiting.delete(id);
    }
    for (const [id, w] of kept) if (!waiting.has(id)) waiting.set(id, w);
    deps.onChange();
    return true;
  }

  function failed(answer: Failure) {
    if (answer.why === "signed-out") deps.onSignedOut();
    return answer.why;
  }

  /** Ask the server for a book's bookmarks. */
  function open(bookId: string): Promise<"ok" | Failure["why"]> {
    return turn(async () => {
      const userId = deps.user();
      if (!userId) return "signed-out";
      await refresh();
      const answer = await deps.server.list(bookId);
      if (!answer.ok) return failed(answer);
      known.set(`${userId}/${bookId}`, new Map(answer.bookmarks.map((b) => [b.page, b])));
      return "ok";
    });
  }

  /** … or for those of every book. */
  function openAll(): Promise<"ok" | Failure["why"]> {
    return turn(async () => {
      const userId = deps.user();
      if (!userId) return "signed-out";
      await refresh();
      const answer = await deps.server.listAll();
      if (!answer.ok) return failed(answer);
      for (const id of known.keys()) if (id.startsWith(`${userId}/`)) known.set(id, new Map());
      for (const { bookId, page, name } of answer.bookmarks) {
        const id = `${userId}/${bookId}`;
        if (!known.has(id)) known.set(id, new Map());
        known.get(id)!.set(page, { page, name });
      }
      readAll.add(userId);
      return "ok";
    });
  }

  /** A book's bookmarks as they are here, by page. */
  function shown(bookId: string): Bookmark[] {
    const userId = deps.user();
    const out = new Map(known.get(`${userId}/${bookId}`));
    for (const w of waiting.values()) {
      if (w.userId !== userId || w.bookId !== bookId) continue;
      if (w.gone) out.delete(w.page);
      else out.set(w.page, { page: w.page, name: w.name });
    }
    return [...out.values()].sort((a, b) => a.page - b.page);
  }

  function change(what: Omit<Waiting, "stamp">) {
    const w = { ...what, stamp: Math.random().toString(36).slice(2) };
    const old = waiting.get(idOf(w));
    waiting.set(idOf(w), w);
    refused.delete(idOf(w));
    mine.add(w);
    unwritten.set(w, old && unwritten.has(old) ? unwritten.get(old) : old);
    deps.onChange();
    deps.store.put(w).then(() => void unwritten.delete(w), deps.onUnsafe);
    void flush();
  }

  function flush(): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    callOff?.();
    callOff = null;
    running = (async () => {
      do {
        again = false;
        if (!(await round())) break;
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  }

  /** Everything once. False: there is no use in going on now. */
  async function round() {
    const userId = deps.user();
    if (!userId) return false;
    await refresh();
    const waits = () => [...waiting.values()].filter((w) => w.userId === userId);
    if (!waits().length) return true;
    return turn(() =>
      deps.run(`folio-bookmarks-${userId}`, async () => {
        // (another tab may have sent some while this one waited for the lock)
        const sure = await refresh();
        for (const w of waits()) if ((sure || mine.has(w)) && !(await send(w))) return false;
        return true;
      }),
    );
  }

  /** False: the others would not get there either. */
  async function send(w: Waiting) {
    const { bookId, page, name, gone } = w;
    const answer = await (gone
      ? deps.server.remove(bookId, page)
      : deps.server.put(bookId, page, name));
    trouble = answer.ok || answer.why === "refused" ? null : answer.why;
    if (!answer.ok && answer.why !== "refused") {
      deps.onChange();
      if (answer.why === "signed-out") deps.onSignedOut();
      else {
        callOff?.();
        callOff = deps.later(() => void flush(), RETRY);
      }
      return answer.why === "later" && !!answer.odd;
    }
    if (answer.ok) arrived(w);
    if (waiting.get(idOf(w)) === w) waiting.delete(idOf(w));
    if (!answer.ok) {
      const { message: why, bookGone } = answer;
      refused.set(idOf(w), { userId: w.userId, bookId, page, why, bookGone });
    }
    deps.onChange();
    await deps.store.remove(w).catch(() => {});
    // (it never got to take the place of the one before it, which would go out again)
    const old = unwritten.get(w);
    if (old) await deps.store.remove(old).catch(() => {});
    unwritten.delete(w);
    if (!answer.ok) deps.onRefused(answer.message, bookId);
    return true;
  }

  /** For whoever wants to show it. */
  function status(): Status {
    const userId = deps.user();
    const count = [...waiting.values()].filter((w) => w.userId === userId).length;
    return {
      waiting: count,
      trouble: count ? trouble : null,
      refused: [...refused.values()]
        .filter((r) => r.userId === userId)
        .map(({ bookId, page, why, bookGone }) => ({ bookId, page, why, bookGone })),
    };
  }

  /** You have read that it was refused. */
  function forget(bookId: string, page: number) {
    if (refused.delete(`${deps.user()}/${bookId}/${page}`)) deps.onChange();
  }

  return {
    status,
    forget,
    open,
    openAll,
    shown,
    flush,
    put: (userId: string, bookId: string, page: number, name: string | null) =>
      change({ userId, bookId, page, name, gone: false }),
    remove: (userId: string, bookId: string, page: number) =>
      change({ userId, bookId, page, name: null, gone: true }),
    /** Were the book's bookmarks read, now or before? */
    knows: (bookId: string) =>
      known.has(`${deps.user()}/${bookId}`) || readAll.has(deps.user() ?? ""),
  };
}
