import { expect, test } from "bun:test";

import type { BookmarkStore, Waiting } from "./bookmarks";
import { countLeft } from "./notes";
import type { Entry, OutboxStore } from "./outbox";

const page = (userId: string, tab: string, n: number, more: Partial<Entry> = {}) =>
  ({ userId, bookId: "b", page: n, tab, ...more }) as Entry;

function stores(entries: Entry[], waiting: Partial<Waiting>[]) {
  return {
    marks: {
      keys: async () => entries,
      get: async ({ userId, page, tab }) =>
        entries.find((e) => e.userId === userId && e.page === page && e.tab === tab),
    } as Partial<OutboxStore> as OutboxStore,
    bookmarks: { all: async () => waiting } as Partial<BookmarkStore> as BookmarkStore,
  };
}

test("what waits is counted for everyone who used this browser", async () => {
  const entries = [page("ann", "one", 1), page("ann", "one", 2), page("bob", "one", 1)];
  expect(await countLeft(stores(entries, [{ userId: "ann" }, { userId: "bob" }]))).toBe(5);
});

test("a page that two tabs left is one change", async () => {
  expect(await countLeft(stores([page("ann", "one", 1), page("ann", "two", 1)], []))).toBe(1);
});

test("marks in a book that is gone wait for nothing", async () => {
  expect(await countLeft(stores([page("ann", "one", 1, { bookGone: true })], []))).toBe(0);
});
