// Strokes on their way to the server. What someone draws is written down in the browser first, and stays there until the
// server says that it has it: through a lost connection, a reload, a closed tab or an expired session.
//
// - An entry is a page that was changed here: what it was before, what went out, and what it should be. When someone
//   else changed the page meanwhile, marks.ts joins the two versions.
// - Each tab writes entries of its own, so writing one down is a single step that also succeeds while the page is being
//   closed. A tab holds a lock with its name for as long as it lives. What a closed tab left is taken over by the next.
// - An entry belongs to the person who drew it, and goes out only while they are signed in.
//
// The storage, the locks, the server and the clock come from outside (notes.ts).

import {
  bytesOf,
  clean,
  keptOf,
  MAX_PAGE_BYTES,
  meet,
  merge,
  reconcile,
  rescue,
  sameMarks,
  union,
  without,
} from "./marks";
import type { Stroke } from "./strokes";

export type Key = { userId: string; bookId: string; page: number; tab: string };
export type Entry = Key & {
  /** The page as it was on the server, before the change */
  base: Stroke[];
  baseVersion: string;
  /** What went out on that version, until its answer comes. A retry sends the same again. */
  sent: Stroke[] | null;
  /** What was erased here. `strokes` lacks nothing else of `base`, so a save takes nothing else off the page. */
  gone?: Stroke[];
  /** What has to stay although `base` has it: a save without an answer may have taken it away, or may yet (marks.ts) */
  kept?: Stroke[];
  /** The page as it should be */
  strokes: Stroke[];
  /** Written down by an app that knows typed notes: what it lacks was erased (`rescue` in marks.ts) */
  knowsTyped?: boolean;
  /** … and by one that knows lines without a note */
  knowsLines?: boolean;
  /** Its book is no longer on the shelf: kept, but never sent */
  bookGone?: boolean;
};

export type OutboxStore = {
  keys(): Promise<Key[]>;
  get(key: Key): Promise<Entry | undefined>;
  /** Everything or nothing. It has to begin at once: the page may be about to close. */
  write(puts: Entry[], gone: Key[]): Promise<void>;
};

export type Locks = {
  /** For as long as the tab lives */
  hold(name: string): void;
  run<T>(name: string, work: () => Promise<T>): Promise<T>;
  /** Only if nobody has it */
  ifFree(name: string, work: () => Promise<void>): Promise<void>;
};

/**
 * later: try again, and leave the other pages waiting too, unless the server is there and only choked on this one (`odd`);
 * signed-out: only once the person has signed in again; refused: never as it is */
export type Failure =
  | { ok: false; why: "later" | "signed-out"; odd?: boolean }
  | { ok: false; why: "refused"; message: string; bookGone: boolean };
/** What will not go out as it is. */
export type Refused = { bookId: string; page: number; why: string; bookGone: boolean };
/** waiting: without the refused ones. trouble: why the last try did not work, while something waits. */
export type Status = {
  waiting: number;
  trouble: "later" | "signed-out" | null;
  refused: Refused[];
};
export type ServerPage = { page: number; strokes: Stroke[]; version: string };
export type Server = {
  list(bookId: string, page?: number): Promise<{ ok: true; pages: ServerPage[] } | Failure>;
  save(
    bookId: string,
    page: number,
    strokes: Stroke[],
    baseVersion: string,
  ): Promise<{ ok: true; version: string } | { ok: false; why: "conflict" } | Failure>;
};

export type OutboxDeps = {
  /** This tab's own name */
  tab: string;
  store: OutboxStore;
  locks: Locks;
  server: Server;
  /** Who is signed in */
  user(): string | null;
  /** Do it after so many ms. Gives back what calls it off. */
  later(work: () => void, ms: number): () => void;
  /** A page is now something else than what was drawn here: `was` became `strokes`. */
  onPage(bookId: string, page: number, strokes: Stroke[], was: Stroke[]): void;
  /** The server will never take this page as it is. */
  onRefused(entry: Entry, why: string): void;
  onSignedOut(): void;
  /** The browser could not write the strokes down: they are lost if the page closes before they are sent. */
  onUnsafe(error: unknown): void;
  /** `status` may say something else now. */
  onChange(): void;
};

/** The version of a page without strokes */
const NONE = "none";
const BOOK_GONE = "The book is no longer on the shelf.";
const TOO_LARGE = "This page is full. Its newest marks are only in this browser.";
const [FIRST_WAIT, LONGEST_WAIT] = [5_000, 60_000];

/** This app knows every kind of stroke. */
const KNOWS = { knowsTyped: true, knowsLines: true };

type Known = Map<number, { strokes: Stroke[]; version: string }>;
type Sent = "done" | "stop";

/** Nobody waits for the answer to its save any more. It may still arrive. */
const giveUp = (entry: Entry) => Object.assign(entry, { kept: keptOf(entry), sent: null });

const keyOf = ({ userId, bookId, page, tab }: Key): Key => ({ userId, bookId, page, tab });

export function createOutbox(deps: OutboxDeps) {
  const { tab, store, locks, server } = deps;
  const lockOf = (name: string) => `folio-tab-${name}`;
  locks.hold(lockOf(tab));

  const entries = new Map<string, Entry>(); // this tab's, by person, book and page
  const refused = new Map<Entry, string>(); // … and why
  let trouble: Status["trouble"] = null;
  const resting = new Set<Entry>(); // (until the next try)
  const known = new Map<string, Known>(); // what is on the server, for the books that were opened here
  const awaited = new Set<string>(); // tabs that left something and are not closed yet
  const turns = new Map<string, Promise<unknown>>();
  let running: Promise<void> | null = null;
  let again = false;
  let wait = FIRST_WAIT;
  let callOff: (() => void) | null = null;

  const idOf = (userId: string, bookId: string, page: number) => `${userId}/${bookId}/${page}`;
  const knownOf = (userId: string, bookId: string) => known.get(`${userId}/${bookId}`);
  const entriesOf = (userId: string | null, bookId?: string) =>
    [...entries.values()].filter(
      (e) => e.userId === userId && (bookId === undefined || e.bookId === bookId),
    );

  /** One thing after another for a book: reading its pages, and each save. */
  function turn<T>(bookId: string, work: () => Promise<T>): Promise<T> {
    const next = (turns.get(bookId) ?? Promise.resolve()).then(work);
    turns.set(
      bookId,
      next.catch(() => {}),
    );
    return next;
  }

  let unsafe = false; // (said once, not at every stroke)
  const write = (puts: Entry[], gone: Key[] = []) => {
    deps.onChange(); // (whatever changes here is written down)
    return store.write(puts, gone.map(keyOf)).then(
      () => void (unsafe = false),
      (error) => {
        if (!unsafe) deps.onUnsafe(error);
        unsafe = true;
      },
    );
  };

  function drop(entry: Entry) {
    entries.delete(idOf(entry.userId, entry.bookId, entry.page));
    refused.delete(entry);
  }

  /** The page becomes something else than what was drawn here. */
  function show(entry: Entry, strokes: Stroke[]) {
    const was = entry.strokes;
    entry.strokes = strokes;
    if (!sameMarks(was, strokes)) deps.onPage(entry.bookId, entry.page, strokes, was);
  }

  // ---------------------------------------------------------------- what other tabs left
  /** Take over the entries of tabs that are closed. `inTurn`: it is this book's turn already. */
  async function adopt(userId: string, bookId?: string, inTurn = false) {
    const keys = await store.keys().catch((): Key[] => []);
    const left = new Map<string, Key[]>();
    for (const key of keys) {
      if (key.userId !== userId || key.tab === tab || (bookId && key.bookId !== bookId)) continue;
      left.set(key.tab, [...(left.get(key.tab) ?? []), key]);
    }
    for (const [name, theirs] of left) {
      let closed = false;
      await locks.ifFree(lockOf(name), async () => {
        closed = true;
        for (const key of theirs) {
          const work = async () => {
            const entry = await store.get(key).catch(() => undefined);
            if (entry) await take(entry);
          };
          // (not while the book is read or saved: that would go by an older page than the entry does)
          await (inTurn ? work() : turn(key.bookId, work));
        }
      });
      if (!closed) waitFor(name);
    }
  }

  /** That tab is still there, or just going: after a reload its lock can outlive it a little. Look again when it is gone. */
  function waitFor(name: string) {
    if (awaited.has(name)) return;
    awaited.add(name);
    void locks
      .run(lockOf(name), async () => {})
      .then(() => {
        awaited.delete(name);
        return flush();
      });
  }

  async function take(left: Entry) {
    const { knowsTyped, knowsLines } = left;
    const unknown = [knowsTyped ? [] : (["type"] as const), knowsLines ? [] : (["under"] as const)];
    const entry = { ...rescue(left, unknown.flat()), ...KNOWS };
    const { userId, bookId, page } = entry;
    const id = idOf(userId, bookId, page);
    const own = entries.get(id);
    const pages = knownOf(userId, bookId);
    if (!pages) {
      // (two of them for one page: the second waits until the first is sent)
      if (own) return;
      const mine = { ...entry, tab };
      entries.set(id, mine);
      return write([mine], [entry]);
    }

    // The book was opened here: what is shown gets the change too.
    const there = pages.get(page) ?? { strokes: [], version: NONE };
    const mine: Entry = own ?? {
      ...keyOf(entry),
      tab,
      base: there.strokes,
      baseVersion: there.version,
      sent: null,
      strokes: there.strokes,
      ...KNOWS,
    };
    const { strokes, gone, kept } = merge(mine, entry);
    Object.assign(mine, { gone, kept });
    show(mine, strokes);
    entries.set(id, mine);
    if (done(mine)) {
      drop(mine);
      return write([], [mine, entry]);
    }
    return write([mine], [entry]);
  }

  // ---------------------------------------------------------------- reading
  /**
   * Ask the server for a book's pages, and put what still waits here on them: `shown` has the result. Without an answer
   * the pages of the last time stay, if there was one (`knows`).
   */
  function open(bookId: string): Promise<"ok" | Failure["why"]> {
    return turn(bookId, async () => {
      const userId = deps.user();
      if (!userId) return "signed-out";
      const answer = await server.list(bookId);
      if (!answer.ok) {
        if (answer.why === "signed-out") deps.onSignedOut();
        return answer.why;
      }
      const pages: Known = new Map(answer.pages.map((p) => [p.page, p]));
      const last = knownOf(userId, bookId);
      known.set(`${userId}/${bookId}`, pages);
      // Whoever has the book open has to hear of what changed since, before anything is drawn on it: what is missing in
      // the next strokes of a page counts as erased.
      for (const page of last ? new Set([...last.keys(), ...pages.keys()]) : []) {
        if (entries.has(idOf(userId, bookId, page))) continue; // (told below)
        const was = last?.get(page)?.strokes ?? [];
        const now = pages.get(page)?.strokes ?? [];
        if (!sameMarks(was, now)) deps.onPage(bookId, page, now, was);
      }
      for (const entry of entriesOf(userId, bookId)) {
        const there = pages.get(entry.page) ?? { strokes: [], version: NONE };
        const strokes = reconcile(entry, there.strokes);
        Object.assign(giveUp(entry), { base: there.strokes, baseVersion: there.version });
        show(entry, strokes);
        await settle(entry);
      }
      await adopt(userId, bookId, true);
      return "ok";
    });
  }

  /** A book's pages as they are here, by number. */
  function shown(bookId: string): Map<number, Stroke[]> {
    const userId = deps.user();
    const out = new Map<number, Stroke[]>();
    if (!userId) return out;
    for (const [page, { strokes }] of knownOf(userId, bookId) ?? []) out.set(page, strokes);
    for (const { page, strokes } of entriesOf(userId, bookId)) out.set(page, strokes);
    return out;
  }

  // ---------------------------------------------------------------- writing
  /** The strokes on a page are now these. They are written down here, and go out as soon as they can. */
  function enqueue(userId: string, bookId: string, page: number, strokes: Stroke[]) {
    // (a new list: the caller goes on drawing in its own. Each stroke once: an undo can bring back one that is there again.)
    const list = union(clean(strokes), []);
    const id = idOf(userId, bookId, page);
    let entry = entries.get(id);
    if (entry) {
      entry.gone = without([...(entry.gone ?? []), ...without(entry.strokes, list)], list);
      entry.strokes = list;
      refused.delete(entry);
    } else {
      const there = knownOf(userId, bookId)?.get(page) ?? { strokes: [], version: NONE };
      if (sameMarks(list, there.strokes)) return;
      entry = {
        userId,
        bookId,
        page,
        tab,
        base: there.strokes,
        baseVersion: there.version,
        sent: null,
        strokes: list,
        gone: without(there.strokes, list),
        ...KNOWS,
      };
      entries.set(id, entry);
    }
    void write([entry]);
    void flush();
  }

  /**
   * Is there nothing left to send? Not while a save that was given up could still take away a stroke that has to stay.
   * Then the same page is saved again: that gives it a new version, on which the old save is refused.
   */
  const done = ({ sent, strokes, base, kept = [] }: Entry) =>
    !sent && sameMarks(strokes, base) && !meet(strokes, kept);

  /** Write an entry down, or away when there is nothing left to send. Says whether it is gone. */
  async function settle(entry: Entry) {
    if (!done(entry)) {
      await write([entry]);
      return false;
    }
    drop(entry);
    await write([], [entry]);
    return true;
  }

  /** Send everything that waits. */
  function flush(): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    callOff?.();
    callOff = null;
    resting.clear();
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
    await adopt(userId);
    const books = new Set(
      entriesOf(userId)
        .filter(waits)
        .map((e) => e.bookId),
    );
    for (const bookId of books) {
      const outcome = await turn(bookId, () =>
        locks.run(`folio-save-${userId}-${bookId}`, () => sendBook(userId, bookId)),
      );
      if (outcome === "stop") return false;
    }
    if (books.size) again = true; // (what came meanwhile, or waited behind these)
    if (!resting.size) wait = FIRST_WAIT;
    return true;
  }

  const waits = (entry: Entry) => !entry.bookGone && !refused.has(entry) && !resting.has(entry);

  async function sendBook(userId: string, bookId: string): Promise<Sent> {
    for (const entry of entriesOf(userId, bookId).filter(waits))
      if ((await send(entry)) === "stop") return "stop";
    return "done";
  }

  async function send(entry: Entry): Promise<Sent> {
    const { userId, bookId, page } = entry;
    for (;;) {
      if (!entry.sent) {
        if (await settle(entry)) return "done";
        if (bytesOf(entry.strokes) > MAX_PAGE_BYTES)
          return refuse(entry, { message: TOO_LARGE, bookGone: false });
        entry.sent = entry.strokes;
        await write([entry]); // (before it goes: whoever finds it must know that it may have arrived)
      }
      const { sent } = entry;
      const answer = await server.save(bookId, page, sent, entry.baseVersion);
      if (!answer.ok && answer.why === "refused" && !answer.bookGone && entry.strokes !== sent) {
        giveUp(entry); // (it has changed since: perhaps it will do now)
        continue;
      }
      if (answer.ok) {
        // Now it is certain: what is on the page, and that no earlier save can arrive. They were made on older versions.
        const { version } = answer;
        trouble = null;
        const gone = without(sent, entry.strokes);
        knownOf(userId, bookId)?.set(page, { strokes: sent, version });
        Object.assign(entry, { base: sent, baseVersion: version, sent: null, gone, kept: [] });
      } else if (answer.why !== "conflict") return fail(entry, answer);
      else {
        const now = await server.list(bookId, page);
        if (!now.ok) return fail(entry, now);
        const there = now.pages.find((p) => p.page === page) ?? { strokes: [], version: NONE };
        knownOf(userId, bookId)?.set(page, there);
        const strokes = reconcile(entry, there.strokes);
        // (one that another tab gave up can have been made on the version that we have only now: `kept` stays)
        Object.assign(giveUp(entry), { base: there.strokes, baseVersion: there.version });
        show(entry, strokes);
      }
      if (await settle(entry)) return "done";
    }
  }

  function fail(entry: Entry, failure: Failure): Sent {
    if (failure.why === "refused") return refuse(entry, failure);
    trouble = failure.why;
    deps.onChange();
    if (failure.why === "signed-out") deps.onSignedOut();
    else {
      callOff?.();
      callOff = deps.later(() => void flush(), wait);
      wait = Math.min(2 * wait, LONGEST_WAIT);
      if (failure.odd) {
        resting.add(entry);
        return "done";
      }
    }
    return "stop";
  }

  function refuse(
    entry: Entry,
    { message, bookGone }: { message: string; bookGone: boolean },
  ): Sent {
    giveUp(entry); // (it was not taken, or an earlier try of it may have been)
    refused.set(entry, message);
    if (bookGone) entry.bookGone = true;
    void write([entry]);
    deps.onRefused(entry, message);
    return "done";
  }

  /** For whoever wants to show it. */
  function status(): Status {
    const all = entriesOf(deps.user());
    const stuck = all.filter((e) => e.bookGone || refused.has(e));
    const waiting = all.length - stuck.length;
    return {
      waiting,
      trouble: waiting ? trouble : null,
      refused: stuck.map((e) => ({
        bookId: e.bookId,
        page: e.page,
        why: refused.get(e) ?? BOOK_GONE,
        bookGone: !!e.bookGone,
      })),
    };
  }

  /** Throw away what was drawn in a book that is gone. Nothing else: the rest may still go out. */
  async function forget(bookId: string, page: number) {
    const entry = entries.get(idOf(deps.user() ?? "", bookId, page));
    if (!entry?.bookGone) return;
    drop(entry);
    await write([], [entry]);
  }

  return {
    open,
    shown,
    status,
    forget,
    enqueue,
    flush,
    /** Were the book's pages read, now or before? */
    knows: (bookId: string) => !!knownOf(deps.user() ?? "", bookId),
    /** How many pages wait, of one book or of all */
    pending: (bookId?: string) => entriesOf(deps.user(), bookId).length,
  };
}
