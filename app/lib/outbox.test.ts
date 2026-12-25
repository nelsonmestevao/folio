import { expect, test } from "bun:test";

import { createOutbox } from "./outbox";
import type { Entry, Key, Locks, OutboxStore, Server } from "./outbox";
import type { Stroke } from "./strokes";

const s = (n: number): Stroke => ({ tool: "pen", w: 0.002, pts: [n, 0.5] });
const [a, b, x, y, z] = [1, 2, 3, 4, 5].map((n) => s(n / 10));
const NONE = { strokes: [] as Stroke[], version: "none" };

/** The server's side, with its rules: a save only goes in on the newest version. */
function fakeServer() {
  const pages = new Map<string, { strokes: Stroke[]; version: string }>();
  let versions = 0;
  const self = {
    /** Every save that reached it: [page, its strokes] */
    saves: [] as [number, Stroke[]][],
    busy: 0,
    most: 0,
    offline: false,
    signedIn: "ann" as string | null,
    /** The next saves arrive, but their answers don't. */
    loseAnswers: 0,
    /** The server is there, but breaks on this page. */
    breaks: 0,
    refuse: null as null | { page: number; bookGone?: boolean },
    hold: null as Promise<void> | null,
    /** The next lists are made now, and get here later. */
    holdLists: null as Promise<void> | null,
    page: (page: number, user = "ann") => pages.get(`${user}/book/${page}`) ?? NONE,
    /** Someone writes on the page from another device. */
    write(page: number, strokes: Stroke[], user = "ann") {
      if (strokes.length)
        pages.set(`${user}/book/${page}`, {
          strokes: structuredClone(strokes),
          version: `v${++versions}`,
        });
      else pages.delete(`${user}/book/${page}`);
    },
    as(user: string): Server {
      const away = () =>
        self.offline
          ? ({ ok: false, why: "later" } as const)
          : self.signedIn !== user
            ? ({ ok: false, why: "signed-out" } as const)
            : null;
      return {
        async list(bookId, page) {
          await Promise.resolve();
          const no = away();
          if (no) return no;
          const all = [...pages]
            .filter(([key]) => key.startsWith(`${user}/${bookId}/`))
            .map(([key, at]) => ({ page: +key.split("/")[2]!, ...structuredClone(at) }));
          if (self.holdLists) await self.holdLists;
          return { ok: true, pages: all.filter((p) => page === undefined || p.page === page) };
        },
        async save(_book, page, strokes, baseVersion) {
          self.busy++;
          self.most = Math.max(self.most, self.busy);
          await Promise.resolve();
          if (self.hold) await self.hold;
          self.busy--;
          const no = away();
          if (no) return no;
          if (self.breaks === page) return { ok: false, why: "later", odd: true };
          if (self.refuse?.page === page)
            return { ok: false, why: "refused", message: "No.", bookGone: !!self.refuse.bookGone };
          self.saves.push([page, structuredClone(strokes)]);
          if (self.page(page, user).version !== baseVersion) return { ok: false, why: "conflict" };
          self.write(page, strokes, user);
          if (self.loseAnswers > 0) {
            self.loseAnswers--;
            return { ok: false, why: "later" };
          }
          return { ok: true, version: self.page(page, user).version };
        },
      };
    },
  };
  return self;
}

/** The browser: what stays in it when a tab is closed, and its locks. */
function fakeBrowser() {
  const kept = new Map<string, Entry>();
  const held = new Map<string, string>();
  const gone = new Set<string>(); // the tabs that are closed
  const waiting: (() => void)[] = [];
  const id = (key: Key) => JSON.stringify([key.userId, key.bookId, key.page, key.tab]);
  const free = (name: string) => {
    held.delete(name);
    for (const go of waiting.splice(0)) go();
  };
  const store: OutboxStore & { full: boolean } = {
    full: false,
    async keys() {
      return [...kept.values()].map(({ userId, bookId, page, tab }) => ({
        userId,
        bookId,
        page,
        tab,
      }));
    },
    async get(key) {
      return structuredClone(kept.get(id(key)));
    },
    async write(puts, gone) {
      if (store.full) throw new Error("full");
      for (const key of gone) kept.delete(id(key));
      for (const entry of puts) kept.set(id(entry), structuredClone(entry));
    },
  };
  const locksOf = (tab: string): Locks => ({
    hold: (name) => void held.set(name, tab),
    async run(name, work) {
      while (held.has(name)) await new Promise<void>((go) => waiting.push(go));
      if (gone.has(tab)) await new Promise(() => {});
      held.set(name, tab);
      try {
        return await work();
      } finally {
        free(name);
      }
    },
    async ifFree(name, work) {
      if (held.has(name)) return;
      held.set(name, tab);
      try {
        await work();
      } finally {
        free(name);
      }
    },
  });
  return {
    kept,
    store,
    locksOf,
    close(tab: string) {
      gone.add(tab);
      for (const [name, t] of [...held]) if (t === tab) free(name);
    },
  };
}

type World = { server: ReturnType<typeof fakeServer>; browser: ReturnType<typeof fakeBrowser> };
const world = (): World => ({ server: fakeServer(), browser: fakeBrowser() });

type Status = ReturnType<typeof createOutbox>["status"];
function openTab(
  { server, browser }: World,
  tab = "one",
  user = "ann",
  onChange: (status: Status) => void = () => {},
) {
  const told: string[] = [];
  const shown: [number, Stroke[]][] = [];
  const timers: (() => void)[] = [];
  let closed = false;
  const there = server.as(user);
  const hears = <T>(answer: T) => (closed ? new Promise<T>(() => {}) : answer);
  const outbox = createOutbox({
    tab,
    store: browser.store,
    locks: browser.locksOf(tab),
    server: {
      // (a closed tab hears no answer, but what it sent arrives)
      list: async (...of) => hears(await there.list(...of)),
      save: async (...of) => hears(await there.save(...of)),
    },
    user: () => (closed ? null : user),
    later: (work) => {
      timers.push(work);
      return () => void timers.splice(timers.indexOf(work), 1);
    },
    onPage: (_book, page, strokes) => void shown.push([page, strokes]),
    onRefused: (entry, why) => void told.push(`refused ${entry.page} ${why}`),
    onSignedOut: () => void told.push("signed out"),
    onUnsafe: () => void told.push("unsafe"),
    onChange: () => onChange(() => outbox.status()),
  });
  return {
    outbox,
    told,
    shown,
    timers,
    draw: (page: number, strokes: Stroke[]) => outbox.enqueue(user, "book", page, strokes),
    close() {
      closed = true;
      browser.close(tab);
    },
  };
}

test("a page that was drawn on arrives, and nothing is left waiting", async () => {
  const w = world();
  const tab = openTab(w);
  await tab.outbox.open("book");
  tab.draw(1, [x]);
  expect(tab.outbox.pending("book")).toBe(1);
  await tab.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([x]);
  expect(tab.outbox.pending("book")).toBe(0);
  expect(w.browser.kept.size).toBe(0);
});

test("saves of a book go out one at a time, and only the newest strokes of a page", async () => {
  const w = world();
  const tab = openTab(w);
  await tab.outbox.open("book");
  let go = () => {};
  w.server.hold = new Promise((done) => (go = done));
  tab.draw(1, [x]);
  await Bun.sleep(1);
  tab.draw(2, [a]);
  tab.draw(1, [x, y]);
  tab.draw(1, [x, y, z]);
  go();
  await tab.outbox.flush();
  expect(w.server.most).toBe(1);
  expect(w.server.saves.filter(([page]) => page === 1)).toEqual([
    [1, [x]],
    [1, [x, y, z]],
  ]);
  expect(w.server.page(2).strokes).toEqual([a]);
});

test("what could not be sent goes out later", async () => {
  const w = world();
  const tab = openTab(w);
  await tab.outbox.open("book");
  w.server.offline = true;
  tab.draw(1, [x]);
  await tab.outbox.flush();
  expect(tab.outbox.pending("book")).toBe(1);
  expect(tab.timers).toHaveLength(1);
  w.server.offline = false;
  tab.timers[0]!();
  await tab.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([x]);
});

test("strokes drawn just before a tab is closed go out from the next one", async () => {
  const w = world();
  const first = openTab(w);
  await first.outbox.open("book");
  w.server.offline = true;
  first.draw(1, [x]);
  await first.outbox.flush();
  first.close();
  w.server.offline = false;

  const second = openTab(w, "two");
  await second.outbox.open("book");
  expect(second.outbox.shown("book").get(1)).toEqual([x]);
  await second.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([x]);
  expect(w.browser.kept.size).toBe(0);
});

test("a stroke that waited from an earlier visit can be erased before it is sent", async () => {
  const w = world();
  w.server.write(1, [a]);
  const first = openTab(w);
  await first.outbox.open("book");
  w.server.offline = true;
  first.draw(1, [a, x]);
  await first.outbox.flush();
  first.close();
  w.server.offline = false;

  const second = openTab(w, "two");
  await second.outbox.open("book");
  second.draw(1, [a]);
  await second.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([a]);
});

test("two devices drew on the same page: both strokes are there", async () => {
  const w = world();
  w.server.write(1, [a]);
  const tab = openTab(w);
  await tab.outbox.open("book");
  w.server.write(1, [a, y]);
  tab.draw(1, [a, x]);
  await tab.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([a, y, x]);
  expect(tab.shown.at(-1)).toEqual([1, [a, y, x]]);
});

test("the answer is lost: the strokes are there once, and what was drawn since is added", async () => {
  const w = world();
  const tab = openTab(w);
  await tab.outbox.open("book");
  w.server.loseAnswers = 1;
  tab.draw(1, [x]);
  await tab.outbox.flush();
  tab.draw(1, [x, y]);
  await tab.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([x, y]);
  expect(tab.outbox.pending("book")).toBe(0);
});

test("the answer is lost and the tab closed: a stroke erased in the next visit stays erased", async () => {
  const w = world();
  const first = openTab(w);
  await first.outbox.open("book");
  w.server.loseAnswers = 1;
  first.draw(1, [x, y]);
  await first.outbox.flush();
  first.draw(1, [y]);
  first.close();
  await Bun.sleep(1);

  const second = openTab(w, "two");
  await second.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([y]);
});

test("the answer is lost, and another device erased one of the strokes: it comes back, for it may never have arrived", async () => {
  const w = world();
  const tab = openTab(w);
  await tab.outbox.open("book");
  w.server.loseAnswers = 1;
  tab.draw(1, [x, y]);
  await tab.outbox.flush();
  w.server.write(1, [y]);
  tab.draw(1, [x, y, z]);
  await tab.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([y, x, z]);
});

test("the tab is closed while a save is on its way: the next one knows that it may have arrived", async () => {
  const w = world();
  const first = openTab(w);
  await first.outbox.open("book");
  let go = () => {};
  w.server.hold = new Promise((done) => (go = done));
  first.draw(1, [x, y]);
  await Bun.sleep(1);
  expect([...w.browser.kept.values()][0]!.sent).toEqual([x, y]);
  go();
});

test("another person's strokes are neither sent nor shown", async () => {
  const w = world();
  const ann = openTab(w);
  await ann.outbox.open("book");
  w.server.offline = true;
  ann.draw(1, [x]);
  await ann.outbox.flush();
  ann.close();
  w.server.offline = false;

  w.server.signedIn = "ben";
  const ben = openTab(w, "two", "ben");
  await ben.outbox.open("book");
  await ben.outbox.flush();
  expect(ben.outbox.shown("book").size).toBe(0);
  expect([...w.browser.kept.values()].map((e) => e.tab)).toEqual(["one"]);
  expect(w.server.saves).toEqual([]);
  ben.close();

  w.server.signedIn = "ann";
  await openTab(w, "three").outbox.flush();
  expect(w.server.page(1).strokes).toEqual([x]);
});

test("signed out: the strokes wait, and the reader is asked", async () => {
  const w = world();
  const tab = openTab(w);
  await tab.outbox.open("book");
  w.server.signedIn = null;
  tab.draw(1, [x]);
  await tab.outbox.flush();
  expect(tab.told).toContain("signed out");
  expect(tab.outbox.pending("book")).toBe(1);
  expect(w.browser.kept.size).toBe(1);
  expect(tab.timers).toHaveLength(0);
});

test("a page that is refused for good stays here, and holds up no other", async () => {
  const w = world();
  const tab = openTab(w);
  await tab.outbox.open("book");
  w.server.refuse = { page: 1 };
  tab.draw(1, [x]);
  tab.draw(2, [y]);
  await tab.outbox.flush();
  await tab.outbox.flush();
  expect(tab.told).toEqual(["refused 1 No."]);
  expect(w.server.page(2).strokes).toEqual([y]);
  expect(tab.outbox.pending("book")).toBe(1);
  // (another stroke is another try)
  w.server.refuse = null;
  tab.draw(1, [x, z]);
  await tab.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([x, z]);
});

test("a page that the server breaks on is tried again, and holds up no other", async () => {
  const w = world();
  const tab = openTab(w);
  await tab.outbox.open("book");
  w.server.breaks = 1;
  tab.draw(1, [x]);
  tab.draw(2, [y]);
  await tab.outbox.flush();
  expect(w.server.page(2).strokes).toEqual([y]);
  expect(tab.timers).toHaveLength(1);
  w.server.breaks = 0;
  tab.timers[0]!();
  await tab.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([x]);
});

test("strokes in a book that is gone are kept, and spoken of only once", async () => {
  const w = world();
  const first = openTab(w);
  await first.outbox.open("book");
  w.server.refuse = { page: 1, bookGone: true };
  first.draw(1, [x]);
  await first.outbox.flush();
  first.close();
  const second = openTab(w, "two");
  await second.outbox.flush();
  expect(second.told).toEqual([]);
  expect(w.browser.kept.size).toBe(1);
});

test("a page that is too large is not sent", async () => {
  const w = world();
  const tab = openTab(w);
  await tab.outbox.open("book");
  const pts = Array.from({ length: 1_000_000 }, () => 0.1234);
  tab.draw(1, [{ ...x!, pts }]);
  await tab.outbox.flush();
  expect(w.server.saves).toEqual([]);
  expect(tab.told).toHaveLength(1);
});

test("two tabs at once: neither sends the other's strokes, and both strokes arrive", async () => {
  const w = world();
  const [one, two] = [openTab(w, "one"), openTab(w, "two")];
  await one.outbox.open("book");
  await two.outbox.open("book");
  w.server.hold = Bun.sleep(5);
  one.draw(1, [x]);
  two.draw(1, [y]);
  await Promise.all([one.outbox.flush(), two.outbox.flush()]);
  expect(w.server.most).toBe(1);
  expect(w.server.page(1).strokes).toHaveLength(2);
  expect(w.browser.kept.size).toBe(0);
});

test("two tabs drew on a page while offline, and both were closed: the third sends both", async () => {
  const w = world();
  w.server.write(1, [a, b]);
  const [one, two] = [openTab(w, "one"), openTab(w, "two")];
  await one.outbox.open("book");
  await two.outbox.open("book");
  w.server.offline = true;
  one.draw(1, [a, b, x]);
  two.draw(1, [b, y]);
  await Promise.all([one.outbox.flush(), two.outbox.flush()]);
  one.close();
  two.close();
  w.server.offline = false;

  await openTab(w, "three").outbox.flush();
  expect(w.server.page(1).strokes).toEqual([b, x, y]);
  expect(w.browser.kept.size).toBe(0);
});

test("the browser can't keep the strokes: they are sent all the same, and the reader is told", async () => {
  const w = world();
  const tab = openTab(w);
  await tab.outbox.open("book");
  w.browser.store.full = true;
  tab.draw(1, [x]);
  await tab.outbox.flush();
  expect(tab.told).toEqual(["unsafe"]);
  expect(w.server.page(1).strokes).toEqual([x]);
});

test("a book that can't be read says so, and shows what it had before", async () => {
  const w = world();
  w.server.write(1, [a]);
  const tab = openTab(w);
  w.server.offline = true;
  expect(await tab.outbox.open("book")).toBe("later");
  expect(tab.outbox.knows("book")).toBe(false);
  w.server.offline = false;
  expect(await tab.outbox.open("book")).toBe("ok");
  tab.draw(1, [a, x]);
  w.server.offline = true;
  expect(await tab.outbox.open("book")).toBe("later");
  expect(tab.outbox.knows("book")).toBe(true);
  expect(tab.outbox.shown("book").get(1)).toEqual([a, x]);
});

test("a list that is changed after it was handed over does not change what waits", async () => {
  const w = world();
  const tab = openTab(w);
  await tab.outbox.open("book");
  const list = [x!];
  tab.draw(1, list);
  list.push(y!);
  await tab.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([x]);
});

test("a book is read again: what other devices drew and erased since is told, page by page", async () => {
  const w = world();
  w.server.write(1, [a]);
  w.server.write(2, [b]);
  const tab = openTab(w);
  await tab.outbox.open("book");
  expect(tab.shown).toEqual([]); // (whoever opens a book asks for its pages: nothing has changed yet)

  w.server.write(1, [a, x]);
  w.server.write(2, []);
  w.server.write(3, [y]);
  await tab.outbox.open("book");
  // (or the next stroke on page 1 would go out as if x had been erased here)
  expect(tab.shown).toEqual([
    [1, [a, x]],
    [2, []],
    [3, [y]],
  ]);
});

test("a tab that closes while another is open: the other takes over at once what it left", async () => {
  const w = world();
  const one = openTab(w, "one");
  await one.outbox.open("book");
  w.server.offline = true;
  one.draw(1, [x]);
  await one.outbox.flush();
  w.server.offline = false;

  // (as after a reload: the page that is going still has its lock when the next one asks)
  const two = openTab(w, "two");
  await two.outbox.open("book");
  await two.outbox.flush();
  expect(two.outbox.shown("book").size).toBe(0);

  one.close();
  await settled();
  expect(two.outbox.shown("book").get(1)).toEqual([x]);
  expect(two.shown).toEqual([[1, [x]]]);
  expect(w.server.page(1).strokes).toEqual([x]);
});

test("a tab takes over strokes drawn after a save whose answer was lost: they are not taken for erased", async () => {
  const w = world();
  w.server.write(1, [a]);
  const [one, two] = [openTab(w, "one"), openTab(w, "two")];
  await one.outbox.open("book");
  await two.outbox.open("book");
  w.server.loseAnswers = 1;
  one.draw(1, [a, x]);
  await one.outbox.flush();
  w.server.offline = true;
  one.draw(1, [a, x, y]);
  await one.outbox.flush();
  w.server.offline = false;
  one.close();
  await settled();
  await two.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([a, x, y]);
  expect(w.browser.kept.size).toBe(0);
});

test("a reload reads the page before the save on its way lands: what was drawn after it stays", async () => {
  const w = world();
  w.server.write(1, [a]);
  const one = openTab(w, "one");
  await one.outbox.open("book");
  let land = () => {};
  w.server.hold = new Promise((done) => (land = done));
  one.draw(1, [a, x]);
  await settled();
  one.draw(1, [a, x, y]);
  await settled();
  one.close();

  const two = openTab(w, "two");
  await two.outbox.open("book"); // (the server still has the old page)
  land();
  w.server.hold = null;
  await settled();
  await two.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([a, x, y]);
  expect(w.browser.kept.size).toBe(0);
});

test("a save that was given up lands after the book is read again: what was drawn after it stays", async () => {
  const w = world();
  w.server.write(1, [a]);
  const tab = openTab(w);
  await tab.outbox.open("book");
  w.server.offline = true;
  tab.draw(1, [a, x]);
  await tab.outbox.flush();
  tab.draw(1, [a, x, y]);
  await tab.outbox.flush();
  w.server.offline = false;
  await tab.outbox.open("book");
  w.server.write(1, [a, x]); // (it was only slow)
  await tab.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([a, x, y]);
});

/** Two tabs with the book open. The second has not heard of `a`, which the first has saved. */
async function twoTabs() {
  const w = world();
  const [one, two] = [openTab(w, "one"), openTab(w, "two")];
  await one.outbox.open("book");
  await two.outbox.open("book");
  one.draw(1, [a]);
  await one.outbox.flush();
  return { w, one, two };
}

test("a tab with an older view takes over what was drawn after an undo: it is not taken for erased", async () => {
  const { w, one, two } = await twoTabs();
  w.server.offline = true;
  one.draw(1, []);
  await one.outbox.flush();
  one.draw(1, [a]);
  one.draw(1, [a, x]);
  await one.outbox.flush();
  one.close();
  await settled();
  w.server.offline = false;
  await two.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([a, x]);
  expect(w.browser.kept.size).toBe(0);
});

test("a closed tab's slow save lands after the next tab met a conflict: what that one drew stays", async () => {
  const { w, one, two } = await twoTabs();
  let land = () => {};
  w.server.hold = new Promise((done) => (land = done));
  one.draw(1, [a, x]);
  await settled();
  w.server.hold = null;
  one.close();
  two.draw(1, [y]);
  // (as soon as the second has the version that the slow save was made on)
  for (let i = 0; i < 400; i++) {
    await Promise.resolve();
    const its = [...w.browser.kept.values()].find((e) => e.tab === "two");
    if (its?.base.length && !its.sent) break;
  }
  land();
  await settled();
  await two.outbox.flush();
  expect(w.server.page(1).strokes).toHaveLength(3);
  expect(w.server.page(1).strokes).toEqual(expect.arrayContaining([a!, x!, y!]));
});

test("a stroke that another device put back is no proof that our save arrived", async () => {
  const w = world();
  w.server.write(1, [a]);
  const tab = openTab(w);
  await tab.outbox.open("book");
  tab.draw(1, []);
  await tab.outbox.flush();
  w.server.offline = true;
  tab.draw(1, [a, x]); // (undone, and a new one)
  await tab.outbox.flush();
  w.server.write(1, [a]); // (the other device undid the same)
  w.server.offline = false;
  await tab.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([a, x]);
});

test("a stroke that was put back outlives the slow save that erased it", async () => {
  const w = world();
  w.server.write(1, [a, b]);
  const before = w.server.page(1).version;
  const tab = openTab(w);
  await tab.outbox.open("book");
  w.server.offline = true;
  tab.draw(1, [a]);
  await tab.outbox.flush();
  tab.draw(1, [a, b]);
  await settled();
  w.server.offline = false;
  await tab.outbox.open("book"); // (the page is as it should be, but the save is still on its way)
  await tab.outbox.flush();
  const late = await w.server.as("ann").save("book", 1, [a], before);
  expect(late).toEqual({ ok: false, why: "conflict" });
  await tab.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([a, b]);
});

test("a stroke that was put back is not lost to a tab that never heard that it was erased", async () => {
  const w = world();
  w.server.write(1, [a]);
  const [one, two] = [openTab(w, "one"), openTab(w, "two")];
  await one.outbox.open("book");
  await two.outbox.open("book");
  one.draw(1, []);
  await one.outbox.flush();
  w.server.offline = true;
  one.draw(1, [a]);
  await one.outbox.flush();
  one.close();
  await settled();
  w.server.offline = false;
  await two.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([a]);
  expect(w.browser.kept.size).toBe(0);
});

test("what a closed tab left is not joined with a list that was made before it", async () => {
  const w = world();
  w.server.write(1, [a]);
  const [one, two] = [openTab(w, "one"), openTab(w, "two")];
  await one.outbox.open("book");
  let come = () => {};
  w.server.holdLists = new Promise((done) => (come = done));
  const opening = two.outbox.open("book"); // (the list has `a`)
  await settled();
  one.draw(1, []);
  await one.outbox.flush();
  w.server.offline = true;
  one.draw(1, [a]);
  await one.outbox.flush();
  one.close();
  w.server.offline = false;
  void two.outbox.flush();
  await settled();
  come();
  w.server.holdLists = null;
  await opening;
  await two.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([a]);
});

test("an undo that puts back a stroke that is there already saves it once", async () => {
  const w = world();
  w.server.write(1, [a, b]);
  const desk = openTab(w);
  await desk.outbox.open("book");
  desk.draw(1, [b]);
  await desk.outbox.flush();
  // (the tablet's save, tried again, brings `a` back. The desk hears of it, and then undoes its erase.)
  desk.draw(1, [structuredClone(a), b, a]);
  await desk.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([a, b]);
});

test("strokes that are erased and put back again and again are kept once", async () => {
  const w = world();
  w.server.write(1, [a, b]);
  const tab = openTab(w);
  await tab.outbox.open("book");
  for (let i = 0; i < 20; i++) {
    w.server.offline = true;
    tab.draw(1, [a]);
    await tab.outbox.flush();
    tab.draw(1, [a, b]);
    await tab.outbox.flush();
    w.server.offline = false;
    w.server.breaks = 1; // (the list comes, but no save gets there)
    await tab.outbox.open("book");
  }
  const [entry] = w.browser.kept.values();
  expect(entry!.kept).toEqual([b]);
});

const settled = () => new Promise((resolve) => setTimeout(resolve, 5));

// ------------------------------------------------------------------ what it says of itself
test("it says how much waits, and whether the last try worked", async () => {
  const w = world();
  const tab = openTab(w);
  await tab.outbox.open("book");
  expect(tab.outbox.status()).toEqual({ waiting: 0, trouble: null, refused: [] });

  w.server.offline = true;
  tab.draw(1, [x]);
  tab.draw(2, [y]);
  await tab.outbox.flush();
  expect(tab.outbox.status()).toEqual({ waiting: 2, trouble: "later", refused: [] });

  w.server.offline = false;
  w.server.signedIn = null;
  await tab.outbox.flush();
  expect(tab.outbox.status().trouble).toBe("signed-out");

  w.server.signedIn = "ann";
  await tab.outbox.flush();
  expect(tab.outbox.status()).toEqual({ waiting: 0, trouble: null, refused: [] });
});

test("it tells of every change", async () => {
  const w = world();
  const seen: number[] = [];
  const tab = openTab(w, "one", "ann", (status) => seen.push(status().waiting));
  await tab.outbox.open("book");
  tab.draw(1, [x]);
  expect(seen.at(-1)).toBe(1);
  await tab.outbox.flush();
  expect(seen.at(-1)).toBe(0);
});

test("a refused page is listed with the reason, until it is changed and taken", async () => {
  const w = world();
  const tab = openTab(w);
  await tab.outbox.open("book");
  w.server.refuse = { page: 1 };
  tab.draw(1, [x]);
  await tab.outbox.flush();
  expect(tab.outbox.status()).toEqual({
    waiting: 0,
    trouble: null,
    refused: [{ bookId: "book", page: 1, why: "No.", bookGone: false }],
  });
  // (it is only kept here: it can't be thrown away by mistake)
  await tab.outbox.forget("book", 1);
  expect(tab.outbox.status().refused).toHaveLength(1);

  w.server.refuse = null;
  tab.draw(1, [y]);
  await tab.outbox.flush();
  expect(tab.outbox.status().refused).toEqual([]);
  expect(w.server.page(1).strokes).toEqual([y]);
});

test("notes in a book that is gone are listed on the next visit too, and can be thrown away", async () => {
  const w = world();
  const first = openTab(w);
  await first.outbox.open("book");
  w.server.refuse = { page: 1, bookGone: true };
  first.draw(1, [x]);
  await first.outbox.flush();
  first.close();

  const next = openTab(w, "two");
  await next.outbox.flush();
  const { refused, waiting } = next.outbox.status();
  expect(waiting).toBe(0);
  expect(refused).toEqual([{ bookId: "book", page: 1, why: expect.any(String), bookGone: true }]);

  await next.outbox.forget("book", 1);
  expect(next.outbox.status().refused).toEqual([]);
  expect(w.browser.kept.size).toBe(0);
});

test("what a tab from before typed notes left does not delete them", async () => {
  const w = world();
  const note: Stroke = { tool: "type", w: 0.02, pts: [0.1, 0.1, 0.4, 0.2], t: "Hm" };
  w.server.write(1, [a, note]);
  // (it dropped the note, and wrote that down as erased)
  await w.browser.store.write(
    [
      {
        userId: "ann",
        bookId: "book",
        page: 1,
        tab: "old",
        base: [a, note],
        baseVersion: w.server.page(1).version,
        sent: null,
        strokes: [a, x],
        gone: [note],
      },
    ],
    [],
  );
  const tab = openTab(w);
  await tab.outbox.flush();
  expect(w.server.page(1).strokes).toHaveLength(3);
  expect(w.server.page(1).strokes).toContainEqual(note);

  // (this one erases it)
  await tab.outbox.open("book");
  tab.draw(1, [a, x]);
  await tab.outbox.flush();
  expect(w.server.page(1).strokes).toEqual([a, x]);
});
