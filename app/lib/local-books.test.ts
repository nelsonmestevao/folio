import { beforeEach, expect, test } from "bun:test";

import {
  bookmarksOf,
  forgetOthers,
  loadLocal,
  localOf,
  mergeBook,
  pageOfFlag,
  replaceLocal,
  safeLook,
  withBookmarks,
} from "./local-books";
import type { ServerBook } from "./queries";

const book: ServerBook = {
  id: "one",
  title: "The Lamps",
  author: "",
  pages: 20,
  aspect: 0.7,
  pageW: 420,
  pageH: null,
  size: 1000,
  fileName: "lamps.pdf",
  fingerprint: "ab",
  insertedAt: "2026-06-01T12:00:00.000000Z",
  canEdit: false,
  markedPages: 0,
  bookmarkCount: 0,
  uploaderId: "u",
  coverV: 2,
  cut: 3,
  from: 3,
  rtl: false,
  look: {
    cloth: "#7c1d25",
    ink: "#efebe2",
    accent: "#d9ab5f",
    coverMode: "image",
    material: null,
    motif: null,
    spineStyle: "serif",
    type: 2,
  },
  text: null,
};

let kept: Map<string, string>;
beforeEach(() => {
  kept = new Map();
  globalThis.localStorage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
    key: (i: number) => [...kept.keys()][i] ?? null,
    get length() {
      return kept.size;
    },
  } as Storage;
});

test("a book nobody touched here is as the server has it, without its nulls", () => {
  const meta = mergeBook(book, {});
  expect(meta).toMatchObject({
    id: "one",
    from: 3,
    cut: 3,
    spread: 0,
    openedAt: 0,
    canEdit: false,
  });
  expect(meta.addedAt).toBe(Date.parse("2026-06-01T12:00:00Z"));
  expect("pageH" in meta).toBe(false);
  expect("rtl" in meta).toBe(false);
  expect("text" in meta).toBe(false);
  expect("material" in meta.look).toBe(false);
});

test("a book that is read from right to left begins at its other end", () => {
  expect(mergeBook({ ...book, rtl: true, from: null }, {}).spread).toBe(10);
});

test("only what is different from the server's book is kept here", () => {
  const meta = mergeBook(book, {});
  expect(localOf(meta, book)).toEqual({});
  Object.assign(meta, { spread: 4, openedAt: 7, turns: 3, title: "Mine", bookmarks: [2] });
  meta.look = { ...meta.look, material: "leather" };
  expect(localOf(meta, book)).toEqual({ spread: 4, openedAt: 7, turns: 3, look: meta.look });
});

test("what was taken away here stays away", () => {
  const meta = mergeBook(book, {});
  delete meta.from;
  delete meta.cut;
  const local = localOf(meta, book);
  expect(local).toEqual({ from: null, cut: null });
  const again = mergeBook(book, local);
  expect(again.from).toBeUndefined();
  expect(again.cut).toBeUndefined();
});

test("everything that is only known here comes back after a reload", () => {
  const meta = mergeBook({ ...book, text: textOf() }, {});
  const mine = {
    openedAt: 1,
    spread: 2,
    side: 1,
    near: { page: 3, u: 0.1, v: 0.2, cm: 5 },
    turns: 4,
    handled: "AQ==",
    from: 2,
    cut: 2,
    nums: { v: 1, runs: [[5, 4]] as [number, number][] },
    own: [[7, 1]] as [number, number][],
    coverV: 3,
    pageTone: "#ffeedd",
    toneV: 2,
    inner: 0.1,
    shelf: "s",
    shelfName: "Shelf",
    section: "A",
    order: 5,
    paper: { type: "laid", gsm: 90 },
    look: { ...meta.look, cloth: "#000000" },
  };
  Object.assign(meta, mine);
  meta.text!.at = { 2: [1, 5] };
  replaceLocal("one", localOf(meta, { ...book, text: textOf() }));
  const back = mergeBook({ ...book, text: textOf() }, loadLocal("one"));
  expect(back).toMatchObject(mine);
  expect(back.text).toEqual({ style: "plain", at: { 2: [1, 5] } });
});

test("only the last of what is kept counts, and nothing at all takes no room", () => {
  replaceLocal("one", { spread: 4 });
  replaceLocal("one", { turns: 2 });
  expect(loadLocal("one")).toEqual({ turns: 2 });
  replaceLocal("one", { turns: undefined });
  expect(kept.size).toBe(0);
});

test("what is kept but can't be read counts as nothing", () => {
  for (const bad of ["{", "null", "[]", "7"]) {
    kept.set("folio.book.one", bad);
    expect(loadLocal("one")).toEqual({});
  }
});

test("without room for all of it, what can be found out again goes first", () => {
  const set = localStorage.setItem;
  localStorage.setItem = (key: string, value: string) => {
    if (value.length > 100) throw new Error("full");
    set(key, value);
  };
  replaceLocal("one", { spread: 4, nums: { v: 1, labels: Array(100).fill("xii") } });
  expect(loadLocal("one")).toEqual({ spread: 4 });
});

test("a look with anything else than hex colours is no look", () => {
  const look = { cloth: "#7c1d25", ink: "#fff", accent: "#d9ab5f", coverMode: "cloth" as const };
  expect(safeLook(look)).toEqual(look);
  expect(safeLook({ ...look, type: 2, material: "leather", glitter: 1 })).toEqual({
    ...look,
    type: 2,
    material: "leather",
  });
  for (const cloth of ['red"><b>', "red", "#12345", "url(//evil)", 7, null])
    expect(safeLook({ ...look, cloth })).toBeNull();
  expect(safeLook({ ...look, material: '"><b>' })).toEqual(look);
  for (const none of [null, undefined, 7, "x", {}]) expect(safeLook(none)).toBeNull();
});

test("colours that someone wrote into localStorage or a backup don't reach the page", () => {
  const bad = { ...mergeBook(book, {}).look, cloth: '"><img src=x>' };
  const meta = mergeBook(book, { look: bad, pageTone: "url(//evil)", spread: 4 });
  expect(meta.look.cloth).toBe("#7c1d25");
  expect(meta.pageTone).toBeUndefined();
  expect(meta.spread).toBe(4);
});

test("a book that the list does not have yet is kept with all that is known of it here", () => {
  const meta = { ...mergeBook(book, {}), shelf: "s", order: 3 };
  const local = localOf(meta);
  expect(local).toMatchObject({ shelf: "s", order: 3, from: 3, cut: 3 });
  expect(mergeBook(book, local)).toMatchObject({ shelf: "s", order: 3 });
});

test("what is kept of books that are gone goes too", () => {
  replaceLocal("one", { spread: 4 });
  replaceLocal("two", { spread: 4 });
  kept.set("folio.theme", "dark");
  forgetOthers(new Set(["one"]));
  expect([...kept.keys()].sort()).toEqual(["folio.book.one", "folio.theme"]);
});

test("bookmarks have a page on the server and a spread here", () => {
  const meta = mergeBook(book, {}); // (its leaves begin with page 3)
  withBookmarks(meta, [
    { page: 6, name: "Six" },
    { page: 7, name: null },
    { page: 11, name: null },
  ]);
  // (pages 6 and 7 lie on one spread: that is one flag)
  expect(meta.bookmarks).toEqual([2, 4]);
  expect(meta.flagNames).toEqual({ 2: "Six" });
  expect(pageOfFlag(meta, 2)).toBe(6);
  expect(bookmarksOf(meta)).toEqual([
    { page: 6, name: "Six" },
    { page: 10, name: null },
  ]);
});

test("a bookmark stays on its page when the leaves are laid another way", () => {
  for (const from of [null, 2, 3]) {
    const meta = mergeBook({ ...book, from }, {});
    for (const page of [2, 6, 7, 20]) {
      withBookmarks(meta, [{ page, name: null }]);
      const flag = pageOfFlag(meta, meta.bookmarks![0]!);
      expect([page, page - 1]).toContain(flag);
      withBookmarks(meta, [{ page: flag, name: null }]);
      expect(pageOfFlag(meta, meta.bookmarks![0]!)).toBe(flag);
    }
  }
});

function textOf(): NonNullable<ServerBook["text"]> {
  return {
    kind: null,
    title: null,
    subtitle: null,
    author: null,
    year: null,
    lang: null,
    suits: null,
    best: null,
    notes: null,
    style: "plain",
    front: null,
    choice: null,
    sheet: null,
  };
}
