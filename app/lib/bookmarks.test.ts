import { expect, test } from "bun:test";

import { createBookmarks } from "./bookmarks";
import type { Bookmark, BookmarkStore, Waiting } from "./bookmarks";

function world() {
  const there = new Map<number, Bookmark>();
  const kept = new Map<string, Waiting>();
  const told: string[] = [];
  const timers: (() => void)[] = [];
  const net = {
    up: true,
    signedIn: true,
    refuse: false,
    calls: 0,
    puts: 0,
    during: () => {},
    /** The server breaks on this page. */
    breaks: 0,
    slowList: null as Promise<void> | null,
  };
  const self = { full: false, changes: 0 };
  const id = (w: Pick<Waiting, "userId" | "bookId" | "page">) =>
    `${w.userId}/${w.bookId}/${w.page}`;
  const store: BookmarkStore = {
    all: async () => [...kept.values()].map((w) => ({ ...w })),
    put: async (w) => {
      if (self.full) throw new Error("full");
      kept.set(id(w), { ...w });
    },
    remove: async (w) => void (kept.get(id(w))?.stamp === w.stamp && kept.delete(id(w))),
  };
  const no = (page?: number) => {
    net.calls++;
    net.during();
    if (!net.up) return { ok: false, why: "later" } as const;
    if (!net.signedIn) return { ok: false, why: "signed-out" } as const;
    if (net.refuse) return { ok: false, why: "refused", message: "No.", bookGone: false } as const;
    if (page && net.breaks === page) return { ok: false, why: "later", odd: true } as const;
    return null;
  };
  const tab = (user = "ann") =>
    createBookmarks({
      store,
      run: (_name, work) => work(),
      server: {
        list: async () => {
          const answer = no() ?? { ok: true as const, bookmarks: [...there.values()] };
          await net.slowList;
          return answer;
        },
        listAll: async () =>
          no() ?? {
            ok: true as const,
            bookmarks: [...there.values()].map((b) => ({ ...b, bookId: "book" })),
          },
        put: async (_book, page, name) =>
          no(page) ?? (net.puts++, there.set(page, { page, name }), { ok: true }),
        remove: async (_book, page) => no() ?? (there.delete(page), { ok: true }),
      },
      user: () => user,
      later: (work) => (timers.push(work), () => {}),
      onChange: () => void self.changes++,
      onRefused: (why) => void told.push(why),
      onSignedOut: () => void told.push("signed out"),
      onUnsafe: () => void told.push("unsafe"),
    });
  return Object.assign(self, { there, kept, told, timers, net, tab });
}

test("a bookmark is there at once, and on the server soon after", async () => {
  const w = world();
  const tab = w.tab();
  await tab.open("book");
  tab.put("ann", "book", 6, null);
  expect(tab.shown("book")).toEqual([{ page: 6, name: null }]);
  await tab.flush();
  expect(w.there.get(6)).toEqual({ page: 6, name: null });
  expect(w.kept.size).toBe(0);
  tab.remove("ann", "book", 6);
  expect(tab.shown("book")).toEqual([]);
  await tab.flush();
  expect(w.there.size).toBe(0);
});

test("one made offline goes out from the next visit, and is shown before that", async () => {
  const w = world();
  const first = w.tab();
  await first.open("book");
  w.net.up = false;
  first.put("ann", "book", 6, "Six");
  await first.flush();
  expect(w.timers).toHaveLength(1);

  w.net.up = true;
  const second = w.tab();
  await second.open("book");
  expect(second.shown("book")).toEqual([{ page: 6, name: "Six" }]);
  await second.flush();
  expect(w.there.get(6)?.name).toBe("Six");
});

test("a change made while the last one is on its way is not lost", async () => {
  const w = world();
  const tab = w.tab();
  await tab.open("book");
  w.net.during = () => {
    w.net.during = () => {};
    tab.put("ann", "book", 6, "Later");
  };
  tab.put("ann", "book", 6, "First");
  await tab.flush();
  expect(w.there.get(6)?.name).toBe("Later");
  expect(w.kept.size).toBe(0);
});

test("signed out: it waits, and only for the person who made it", async () => {
  const w = world();
  const ann = w.tab();
  await ann.open("book");
  w.net.signedIn = false;
  ann.put("ann", "book", 6, null);
  await ann.flush();
  expect(w.told).toEqual(["signed out"]);
  w.net.signedIn = true;
  const ben = w.tab("ben");
  await ben.open("book");
  await ben.flush();
  expect(ben.shown("book")).toEqual([]);
  expect(w.there.size).toBe(0);
  expect(w.kept.size).toBe(1);
});

test("one that is refused is taken back, and the reader is told", async () => {
  const w = world();
  const tab = w.tab();
  await tab.open("book");
  w.net.refuse = true;
  tab.put("ann", "book", 6, null);
  await tab.flush();
  expect(w.told).toEqual(["No."]);
  expect(tab.shown("book")).toEqual([]);
  expect(w.kept.size).toBe(0);
});

test("two tabs: a removal that the other tab has sent is not sent again over a newer bookmark", async () => {
  const w = world();
  w.there.set(6, { page: 6, name: "Mine" });
  const [one, two] = [w.tab(), w.tab()];
  await one.open("book");
  await two.open("book");
  w.net.up = false;
  one.remove("ann", "book", 6);
  await one.flush();
  await two.flush();
  w.net.up = true;
  await one.flush();
  one.put("ann", "book", 6, "Again");
  await one.flush();
  await two.flush();
  expect(w.there.get(6)?.name).toBe("Again");
});

test("two tabs: a bookmark that was taken away does not come back from the other tab", async () => {
  const w = world();
  const [one, two] = [w.tab(), w.tab()];
  await one.open("book");
  await two.open("book");
  w.net.up = false;
  one.put("ann", "book", 6, "Six");
  await one.flush();
  await two.flush();
  w.net.up = true;
  await one.flush();
  expect(two.shown("book")).toEqual([{ page: 6, name: "Six" }]);
  one.remove("ann", "book", 6);
  await one.flush();
  await two.flush();
  expect(w.there.size).toBe(0);
});

test("two tabs: what the other tab has sent stays in view", async () => {
  const w = world();
  const [one, two] = [w.tab(), w.tab()];
  await two.open("book");
  w.net.up = false;
  one.put("ann", "book", 6, "Six");
  await one.flush();
  await two.flush();
  w.net.up = true;
  await one.flush();
  await two.flush();
  expect(w.net.puts).toBe(1);
  expect(two.shown("book")).toEqual([{ page: 6, name: "Six" }]);
});

test("a bookmark that the browser could not write down is sent all the same", async () => {
  const w = world();
  w.full = true;
  const tab = w.tab();
  await tab.open("book");
  w.net.up = false;
  tab.put("ann", "book", 6, "Six");
  await tab.flush();
  expect(w.told).toEqual(["unsafe"]);
  w.net.up = true;
  await tab.flush();
  expect(w.there.get(6)?.name).toBe("Six");
});

test("a bookmark that the server chokes on does not hold up the others", async () => {
  const w = world();
  const tab = w.tab();
  await tab.open("book");
  w.net.breaks = 5;
  tab.put("ann", "book", 5, null);
  tab.put("ann", "book", 6, null);
  await tab.flush();
  expect([...w.there.keys()]).toEqual([6]);
  expect(w.timers.length).toBeGreaterThan(0);
  w.net.breaks = 0;
  await tab.flush();
  expect([...w.there.keys()].sort()).toEqual([5, 6]);
});

test("a list that was asked for before a change went out does not hide the change", async () => {
  const w = world();
  const tab = w.tab();
  await tab.open("book");
  let answer = () => {};
  w.net.slowList = new Promise((done) => (answer = done));
  const opened = tab.open("book");
  await Bun.sleep(1);
  tab.put("ann", "book", 6, "Six");
  const flushed = tab.flush();
  await Bun.sleep(1);
  answer();
  await opened;
  await flushed;
  expect(tab.shown("book")).toEqual([{ page: 6, name: "Six" }]);
});

test("those of every book come with one question, and what is changed after goes on top", async () => {
  const w = world();
  w.there.set(6, { page: 6, name: "Six" });
  const tab = w.tab();
  expect(tab.knows("book")).toBe(false);
  expect(await tab.openAll()).toBe("ok");
  expect(w.net.calls).toBe(1);
  expect(tab.knows("other")).toBe(true);
  expect(tab.shown("book")).toEqual([{ page: 6, name: "Six" }]);
  expect(tab.shown("other")).toEqual([]);
  tab.put("ann", "other", 2, null);
  await tab.flush();
  expect(tab.shown("other")).toEqual([{ page: 2, name: null }]);
});

test("without room for the newer change, the older one does not go out after it", async () => {
  const w = world();
  const tab = w.tab();
  await tab.open("book");
  w.net.up = false;
  tab.put("ann", "book", 6, "Old");
  await tab.flush();
  w.full = true;
  tab.put("ann", "book", 6, "New");
  await tab.flush();
  w.net.up = true;
  await tab.flush();
  await w.tab().flush();
  expect(w.there.get(6)?.name).toBe("New");
  expect(w.kept.size).toBe(0);
});

test("it says how much waits, whether the last try worked, and what was refused", async () => {
  const w = world();
  const tab = w.tab();
  await tab.open("book");
  expect(tab.status()).toEqual({ waiting: 0, trouble: null, refused: [] });

  w.net.up = false;
  tab.put("ann", "book", 6, null);
  await tab.flush();
  expect(tab.status()).toEqual({ waiting: 1, trouble: "later", refused: [] });
  w.net.up = true;
  w.net.signedIn = false;
  await tab.flush();
  expect(tab.status().trouble).toBe("signed-out");

  w.net.signedIn = true;
  w.net.refuse = true;
  await tab.flush();
  const refused = [{ bookId: "book", page: 6, why: "No.", bookGone: false }];
  expect(tab.status()).toEqual({ waiting: 0, trouble: null, refused });
  expect(w.changes).toBeGreaterThan(0);

  tab.forget("book", 6);
  expect(tab.status().refused).toEqual([]);
});
