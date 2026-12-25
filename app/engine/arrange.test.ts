import { beforeEach, expect, test } from "bun:test";

import {
  authorName,
  layout,
  orderBetween,
  type OrderKey,
  reconcileShelves,
  sectionsOf,
  seedManualOrder,
  sortBooks,
  status,
  titleKey,
} from "./arrange.ts";
import type { BookMeta } from "./types.ts";

let added = 0;
beforeEach(() => {
  added = 0;
});

/** A book with only what the test is about; each is added after the one before. */
const book = ({
  cloth = "#888888",
  ...rest
}: Partial<BookMeta> & { cloth?: string }): BookMeta => ({
  id: rest.title ?? "x",
  title: "",
  author: "",
  pages: 100,
  aspect: 0.7,
  size: 1,
  fileName: "x.pdf",
  addedAt: ++added,
  openedAt: 0,
  spread: 0,
  bookmarks: [],
  look: { cloth, ink: "#ffffff", accent: "#ffffff", coverMode: "cloth" },
  ...rest,
});
const titles = (list: BookMeta[]) => list.map((m) => m.title).join(" ");

test("a title is sorted without its article and its quotation marks", () => {
  expect(titleKey("The Trial")).toBe("Trial");
  expect(titleKey("«Der Prozess»")).toBe("Der Prozess»");
  expect(titleKey("L'Étranger")).toBe("L'Étranger");
  expect(titleKey("Die Verwandlung")).toBe("Verwandlung");
});

test("the author's surname", () => {
  const of = (a: string) => [authorName(a)?.surname, authorName(a)?.display];
  expect(of("Henry David Thoreau")).toEqual(["Thoreau", "Thoreau"]);
  expect(of("Thoreau, Henry David")).toEqual(["Thoreau", "Thoreau"]);
  expect(of("Ludwig van Beethoven")).toEqual(["Beethoven", "van Beethoven"]);
  expect(of("Ann Lee and Bob Ray")).toEqual(["Lee", "Lee"]);
  expect(of("Martin Luther King Jr.")).toEqual(["King", "King"]);
  expect(of("Plato")).toEqual(["Plato", "Plato"]);
  expect(authorName("")).toBeNull();
});

test("what has been read of a book", () => {
  expect(status(book({}))).toBe("unread");
  expect(status(book({ openedAt: 1, spread: 10 }))).toBe("reading");
  expect(status(book({ openedAt: 1, spread: 49 }))).toBe("finished");
});

test.each<[OrderKey, string]>([
  ["added", "C The_B A"],
  ["recent", "A C The_B"],
  ["title", "A The_B C"],
  ["author", "The_B A C"],
  // Around the wheel from red; a grey comes last.
  ["colour", "The_B A C"],
  // Tall ones first, then thick ones
  ["size", "A The_B C"],
  // Being read, not begun, finished
  ["progress", "C The_B A"],
  ["marked", "The_B A C"],
  ["manual", "A C The_B"],
])("order: %s", (order, wanted) => {
  const list = [
    book({ title: "C", author: "Zed", openedAt: 5, spread: 9, aspect: 0.8, order: 2 }),
    book({ title: "The B", author: "Al Ax", cloth: "#cc2020", pages: 90, order: 3 }),
    book({
      title: "A",
      author: "Bo By",
      cloth: "#2040cc",
      openedAt: 9,
      spread: 50,
      bookmarks: [1],
      order: 1,
    }),
  ];
  const marks = new Map([["The B", 4]]);
  const spaced = (l: BookMeta[]) => titles(l).replace("The B", "The_B");
  expect(spaced(sortBooks(list, order, false, marks))).toBe(wanted);
  expect(spaced(sortBooks(list, order, true, marks))).toBe(wanted.split(" ").reverse().join(" "));
  // The list that came in is left as it was.
  expect(titles(list)).toBe("C The B A");
});

const sections = (metas: BookMeta[], options: Parameters<typeof layout>[1]) => {
  const { mode, rows } = layout(metas, options);
  expect(mode).toBe("row");
  expect(rows).toHaveLength(1);
  return rows[0].sections?.map((s) => [s.label, titles(rows[0].metas.slice(s.from, s.to))]);
};

test("group: none is one row", () => {
  const { mode, rows } = layout([book({ title: "B" }), book({ title: "A" })], { order: "title" });
  expect([mode, rows.length, rows[0].sections, titles(rows[0].metas)]).toEqual([
    "row",
    1,
    null,
    "A B",
  ]);
});

test("group: letter", () => {
  const list = [
    book({ title: "Émile" }),
    book({ title: "1984" }),
    book({ title: "The Egg" }),
    book({ title: "Dune" }),
  ];
  expect(sections(list, { group: "letter" })).toEqual([
    ["D", "Dune"],
    ["E", "Émile The Egg"],
    ["#", "1984"],
  ]);
});

test("group: status", () => {
  const list = [
    book({ title: "Done", openedAt: 1, spread: 50 }),
    book({ title: "New" }),
    book({ title: "Now", openedAt: 1, spread: 5 }),
  ];
  expect(sections(list, { group: "status" })).toEqual([
    ["Reading now", "Now"],
    ["Not started", "New"],
    ["Finished", "Done"],
  ]);
});

test("group: author, where one with a single book shares a letter", () => {
  const list = [
    book({ title: "Nobody's" }),
    book({ title: "Logic", author: "G. W. F. Hegel" }),
    book({ title: "Spirit", author: "Georg Wilhelm Friedrich Hegel" }),
    book({ title: "Odes", author: "Horace" }),
    book({ title: "Iliad", author: "Homer" }),
    book({ title: "Ethics", author: "Aristotle" }),
  ];
  expect(sections(list, { group: "author", order: "title" })).toEqual([
    ["A", "Ethics"],
    ["H", "Iliad Odes"],
    ["Hegel", "Logic Spirit"],
    ["No author", "Nobody's"],
  ]);
});

test("group: shelves is a case, a row for each, the loose books last", () => {
  const shelves = [
    { id: "s1", name: "One" },
    { id: "s2", name: "Two" },
  ];
  const list = [
    book({ title: "B", shelf: "s1", section: "10 Late" }),
    book({ title: "A", shelf: "s1", section: "2 Early" }),
    book({ title: "C", shelf: "s1" }),
    book({ title: "Loose" }),
    book({ title: "Lost", shelf: "gone" }),
  ];
  const { mode, rows } = layout(list, { group: "shelves", shelves });
  expect(mode).toBe("case");
  expect(rows.map((r) => [r.key, r.label, titles(r.metas)])).toEqual([
    ["shelf:s1", "One", "C A B"],
    ["shelf:s2", "Two", ""],
    ["shelf:none", "Not on a shelf", "Loose Lost"],
  ]);
  expect(rows[0].sections).toEqual([
    { label: "", from: 0, to: 1 },
    { label: "2 Early", from: 1, to: 2 },
    { label: "10 Late", from: 2, to: 3 },
  ]);
  expect(rows[1].sections).toBeNull();
  expect(sectionsOf(list, "s1")).toEqual(["2 Early", "10 Late"]);
});

test("a shelf that only its books know comes back", () => {
  const shelves = [{ id: "s1", name: "One" }];
  const list = [book({ shelf: "s1" }), book({ shelf: "s2", shelfName: "Two" })];
  expect(reconcileShelves(shelves, list)).toBe(true);
  expect(shelves).toEqual([
    { id: "s1", name: "One" },
    { id: "s2", name: "Two" },
  ]);
  expect(reconcileShelves(shelves, list)).toBe(false);
});

test("your own order: a number between two books", () => {
  const list = [book({ title: "A" }), book({ title: "B" })];
  expect(seedManualOrder(list)).toHaveLength(2);
  expect(seedManualOrder(list)).toEqual([]);
  const [a, b] = list;
  expect(orderBetween(a, b)).toBe(1536);
  expect(orderBetween(null, a)).toBe(0);
  expect(orderBetween(b, null)).toBe(3072);
  expect(orderBetween(null, null)).toBe(1024);
});
