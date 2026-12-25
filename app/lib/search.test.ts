import { expect, test } from "bun:test";

import { matching } from "./search";

const books = [
  { title: "Les Misérables", author: "Victor Hugo" },
  { title: "The Lamp Keeper", author: "Ada Lind" },
  { title: "Lamps", author: "" },
];
const found = (query: string) => matching(books, query).map(({ title }) => title);

test("a book is found by words of its title and its author, in any order", () => {
  expect(found("lamp")).toEqual(["The Lamp Keeper", "Lamps"]);
  expect(found("lind keeper")).toEqual(["The Lamp Keeper"]);
  expect(found("lind hugo")).toEqual([]);
});

test("accents and capitals don't matter", () => {
  expect(found("MISERABLES")).toEqual(["Les Misérables"]);
});

test("without a word they are all there", () => {
  expect(found("  ")).toHaveLength(3);
});
