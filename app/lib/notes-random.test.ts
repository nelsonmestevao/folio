// Random days with a book: tabs that open and close in the middle of a save, a second device, lost connections, lost
// answers, saves that land long after they were given up, and undo. Whatever happens, a stroke that nobody erased is on the server once, on its page, and nothing is left waiting.
// The seeds are fixed: a run that fails fails again.

import { expect, test } from "bun:test";

import { type Bookmark, createBookmarks, type Waiting } from "./bookmarks";
import { join } from "./marks";
import { createOutbox, type Entry, type Key, type Locks, type ServerPage } from "./outbox";
import type { Stroke } from "./strokes";

// (more of them, by hand: `FROM=10000 RUNS=20000 mix bun.test lib/notes-random.test.ts`)
const FROM = Number(process.env.FROM ?? 1);
const RUNS = Number(process.env.RUNS ?? 1500);
const PAGES = [1, 2];
const LATER = { ok: false, why: "later" } as const;

/** The same numbers for the same seed. */
function numbers(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const below = (n: number) => Math.floor(next() * n);
  return {
    below,
    one: <T>(of: T[]) => of[below(of.length)] as T,
    chance: (p: number) => next() < p,
  };
}
type Numbers = ReturnType<typeof numbers>;

const steps = async (n: number) => {
  for (let i = 0; i < n; i++) await Promise.resolve();
};
const never = () => new Promise<never>(() => {});

/** The server, for one person and one book. A save goes in only on the newest version. */
function makeServer({ below, chance }: Numbers) {
  const marks = new Map<number, Omit<ServerPage, "page">>();
  const bookmarks = new Map<number, Bookmark>();
  let versions = 0;
  const self = {
    marks,
    bookmarks,
    /** Devices without a connection */
    away: new Set<string>(),
    /** How often an answer is lost on its way back */
    lossy: 0,
    /** How often a save takes long to get there */
    slow: 0,
    page: (page: number) => marks.get(page) ?? { strokes: [], version: "none" },
    /** A request: it takes a while to get there, and its answer to come back. */
    async ask<T>(device: string, work: () => T, save = false): Promise<T | typeof LATER> {
      await steps(1 + below(save && chance(self.slow) ? 150 : 6));
      if (self.away.has(device)) return LATER;
      const answer = structuredClone(work());
      await steps(1 + below(6));
      return chance(self.lossy) ? LATER : answer;
    },
    save(page: number, strokes: Stroke[], base: string) {
      if (self.page(page).version !== base) return { ok: false, why: "conflict" } as const;
      if (strokes.length) marks.set(page, { strokes, version: `v${++versions}` });
      else marks.delete(page);
      return { ok: true, version: self.page(page).version } as const;
    },
  };
  return self;
}
type Server = ReturnType<typeof makeServer>;

/** A browser: what stays when a tab is closed, and the locks of its tabs. */
function makeBrowser(device: string) {
  const marks = new Map<string, Entry>();
  const bookmarks = new Map<number, Waiting>();
  const held = new Map<string, string>();
  const waiting: (() => void)[] = [];
  const free = (names: string[]) => {
    for (const name of names) held.delete(name);
    for (const go of waiting.splice(0)) go();
  };
  return {
    device,
    marks,
    bookmarks,
    close: (tab: string) => free([...held].filter(([, t]) => t === tab).map(([name]) => name)),
    locksOf(tab: string, dead: () => boolean): Locks {
      const having = async <T>(name: string, work: () => Promise<T>) => {
        held.set(name, tab);
        try {
          return await work();
        } finally {
          if (held.get(name) === tab) free([name]);
        }
      };
      return {
        hold: (name) => void held.set(name, tab),
        async run(name, work) {
          while (held.has(name)) await new Promise<void>((go) => waiting.push(go));
          return dead() ? never() : having(name, work);
        },
        async ifFree(name, work) {
          if (dead()) return never();
          if (!held.has(name)) await having(name, work);
        },
      };
    },
  };
}
type Browser = ReturnType<typeof makeBrowser>;

/** A tab with the book open. Once it is closed nothing goes on in it, but a request that left still arrives. */
function openTab(name: string, server: Server, browser: Browser) {
  const { device } = browser;
  let dead = false;
  const alive = async <T>(work: Promise<T>): Promise<T> => {
    const result = await work;
    return dead ? never() : result;
  };
  const ask = <T>(work: () => T, save = false) => {
    if (dead) return never();
    const asked = server.ask(device, work, save);
    // (it gives up on some, and they arrive all the same)
    const tired = steps(60).then(() => LATER);
    return alive(save ? Promise.race([asked, tired]) : asked);
  };
  // (what is asked of IndexedDB begins at once, and is done even if the tab closes)
  const kept = <T>(work: () => T): Promise<T> => {
    if (dead) return never();
    const result = structuredClone(work());
    return alive(steps(2).then(() => result));
  };
  const idOf = (k: Key) => `${k.page}/${k.tab}`;
  const locks = browser.locksOf(name, () => dead);
  const common = {
    user: () => "ann",
    later: () => () => {},
    onRefused: () => {},
    onSignedOut: () => {},
    onChange() {},
    onUnsafe: () => {},
  };

  /** The pages as they are drawn (ink.ts), and those that are not saved yet */
  const ink = new Map<number, Stroke[]>();
  const unsaved = new Set<number>();
  /** What can be undone: a stroke that was drawn, or one that was erased */
  const undos: { page: number; stroke: Stroke; drawn: boolean }[] = [];
  let ready = false;
  const outbox = createOutbox({
    ...common,
    tab: name,
    locks,
    store: {
      keys: () =>
        kept(() =>
          [...browser.marks.values()].map(({ userId, bookId, page, tab }) => ({
            userId,
            bookId,
            page,
            tab,
          })),
        ),
      get: (key) => kept(() => browser.marks.get(idOf(key))),
      write: (puts, gone) =>
        kept(() => {
          for (const key of gone) browser.marks.delete(idOf(key));
          for (const entry of puts) browser.marks.set(idOf(entry), structuredClone(entry));
        }),
    },
    server: {
      list: (_book, only) =>
        ask(() => ({
          ok: true as const,
          pages: [...server.marks]
            .map(([page, at]) => ({ page, ...at }))
            .filter(({ page }) => only === undefined || page === only),
        })),
      save(_book, page, strokes, base) {
        const sent = structuredClone(strokes);
        return ask(() => server.save(page, sent, base), true);
      },
    },
    onPage: (_book, page, now, was) => void ink.set(page, join(was, ink.get(page) ?? [], now)),
  });

  const bookmarks = createBookmarks({
    ...common,
    run: locks.run,
    store: {
      all: () => kept(() => [...browser.bookmarks.values()]),
      put: (w) => kept(() => void browser.bookmarks.set(w.page, { ...w })),
      remove: (w) =>
        kept(() => {
          if (browser.bookmarks.get(w.page)?.stamp === w.stamp) browser.bookmarks.delete(w.page);
        }),
    },
    server: {
      list: () => ask(() => ({ ok: true as const, bookmarks: [...server.bookmarks.values()] })),
      listAll: () =>
        ask(() => ({
          ok: true as const,
          bookmarks: [...server.bookmarks.values()].map((b) => ({ ...b, bookId: "book" })),
        })),
      put: (_book, page, title) =>
        ask(() => {
          server.bookmarks.set(page, { page, name: title });
          return { ok: true as const };
        }),
      remove: (_book, page) =>
        ask(() => {
          server.bookmarks.delete(page);
          return { ok: true as const };
        }),
    },
  });

  return {
    name,
    browser,
    outbox,
    bookmarks,
    ink,
    undos,
    isReady: () => ready,
    async load() {
      void (ready ? bookmarks.openAll() : bookmarks.open("book"));
      const answer = await outbox.open("book");
      if (ready || (answer !== "ok" && !outbox.knows("book"))) return;
      for (const [page, strokes] of outbox.shown("book")) ink.set(page, [...strokes]);
      ready = true;
    },
    change(page: number, strokes: Stroke[]) {
      ink.set(page, strokes);
      unsaved.add(page);
    },
    save() {
      for (const page of unsaved) outbox.enqueue("ann", "book", page, ink.get(page) ?? []);
      unsaved.clear();
    },
    flush: () => Promise.all([outbox.flush(), bookmarks.flush()]),
    close() {
      this.save();
      dead = true;
      browser.close(name);
    },
  };
}
type Tab = ReturnType<typeof openTab>;

async function day(seed: number) {
  const random = numbers(seed);
  const { below, one, chance } = random;
  const server = makeServer(random);
  server.lossy = one([0, 0, 0.15]);
  server.slow = one([0, 0.3]);
  const desk = makeBrowser("desk");
  const tablet = makeBrowser("tablet");
  let names = 0;
  const open = (browser: Browser) => {
    const tab = openTab(`t${++names}`, server, browser);
    void tab.load();
    return tab;
  };
  const tabs: Tab[] = [open(desk), open(tablet)];
  const pageOf = new Map<number, number>(); // each stroke that was drawn, and where
  /** Each stroke that is erased, and the tabs that did it and did not undo it */
  const erased = new Map<number, Set<string>>();
  const erase = (stroke: Stroke, tab: Tab) => {
    const n = stroke.pts[0]!;
    erased.set(n, (erased.get(n) ?? new Set()).add(tab.name));
  };
  const isErased = (n: number) => !!erased.get(n)?.size;
  /** The last change of each page's bookmark, all made at the desk */
  const flags = new Map<number, string | null>();

  for (let i = 0; i < 30; i++) {
    const tab = one(tabs);
    const page = one(PAGES);
    const what = below(14);
    if (what < 4 && tab.isReady()) {
      const n = pageOf.size + 1;
      pageOf.set(n, page);
      const stroke: Stroke = { tool: "pen", w: 0.002, pts: [n, n] };
      tab.change(page, [...(tab.ink.get(page) ?? []), stroke]);
      tab.undos.push({ page, stroke, drawn: true });
      if (chance(0.7)) tab.save();
    } else if (what === 4 && tab.isReady() && tab.ink.get(page)?.length) {
      const gone = one(tab.ink.get(page)!);
      erase(gone, tab);
      tab.undos.push({ page, stroke: gone, drawn: false });
      tab.change(
        page,
        tab.ink.get(page)!.filter((s) => s !== gone),
      );
      if (chance(0.7)) tab.save();
    } else if (what >= 12) {
      const last = tab.undos.pop();
      if (last) {
        const { stroke, drawn } = last;
        const now = tab.ink.get(last.page) ?? [];
        // (as ink.ts does it: by the object, so a stroke that came back meanwhile is there twice after an undo)
        const others = now.filter((s) => s !== stroke);
        if (drawn) erase(stroke, tab);
        else erased.get(stroke.pts[0]!)?.delete(tab.name);
        tab.change(last.page, drawn ? others : [...now, stroke]);
        if (chance(0.7)) tab.save();
      }
    } else if (what === 5) {
      const { device } = tab.browser;
      if (!server.away.delete(device)) server.away.add(device);
    } else if (what === 6) {
      tab.close();
      tabs[tabs.indexOf(tab)] = open(tab.browser);
    } else if (what === 7) {
      // up to three tabs at the desk
      if (tabs.length < 4) tabs.push(open(desk));
      else tabs.splice(tabs.indexOf(tab), 1, open(tab.browser)) && tab.close();
    } else if (what === 8) void tab.load();
    else if (what === 9) void tab.flush();
    else if (tab.browser === desk) {
      const name = chance(0.4) ? null : `n${i}`; // (null: taken away)
      if (name) tab.bookmarks.put("ann", "book", page, name);
      else tab.bookmarks.remove("ann", "book", page);
      flags.set(page, name);
    }
    await steps(below(25));
  }

  // In the end every device is connected, and every tab gets to send what it has.
  server.away.clear();
  server.lossy = 0;
  server.slow = 0;
  await steps(200);
  for (const tab of tabs) tab.save();
  for (let i = 0; i < 6; i++) {
    for (const tab of tabs) void tab.flush();
    await steps(400);
  }
  for (const tab of tabs) void tab.bookmarks.openAll();
  await steps(400);
  const wrong: string[] = [];
  const there = PAGES.flatMap((page) => server.page(page).strokes.map((s) => [s.pts[0]!, page]));
  for (const [n, page] of pageOf) {
    const at = there.filter(([m]) => m === n).map(([, p]) => p);
    if (!at.length && !isErased(n)) wrong.push(`stroke ${n} is lost`);
    if (at.length > 1) wrong.push(`stroke ${n} is there ${at.length} times`);
    if (at.some((p) => p !== page)) wrong.push(`stroke ${n} is on another page`);
  }
  if (desk.marks.size + tablet.marks.size) wrong.push("strokes still wait");
  for (const [page, name] of flags)
    if ((server.bookmarks.get(page)?.name ?? null) !== name)
      wrong.push(`the bookmark on page ${page} is not the last one`);
  for (const tab of tabs)
    for (const { page, name } of tab.bookmarks.shown("book"))
      if (flags.get(page) !== name) wrong.push(`${tab.name} shows an old bookmark on page ${page}`);
  if (desk.bookmarks.size) wrong.push("bookmarks still wait");
  return { wrong, back: there.some(([n]) => isErased(n!)) };
}

test("random days: no stroke is lost, doubled, on a wrong page or left waiting, and the last bookmark counts", async () => {
  const wrong: string[] = [];
  let back = 0;
  for (let seed = FROM; seed < FROM + RUNS; seed++) {
    const result = await day(seed);
    if (result.wrong.length) wrong.push(`seed ${seed}: ${result.wrong.join(", ")}`);
    if (result.back) back++;
  }
  if (process.env.SHOW_BACK) console.log(`an erased stroke came back in ${back} of ${RUNS}`);
  expect(wrong).toEqual([]);
}, 120_000);
