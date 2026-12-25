import { expect, test } from "bun:test";

import { B, I } from "./faces.ts";
import { said } from "./gather.ts";
import { isMarkdown } from "./md.ts";
import { readTxt } from "./txt.ts";

const BOOK = `---
title: The Long Road
author: Anna Weaver
year: 1901
---

# One

It was *dry* and **hot**.[^1] He said "no" -- twice,
and went &amp; sat down.

> A quoted line.

- first
- second

| Year | Rain |
|------|------|
| 1900 | none |

---

## The Mill

See [the river](https://example.org/river).

# Two

The end.

[^1]: In *August*.
`;

const read = () => readTxt(BOOK, "road.md");

test("Markdown is told by its name or by its marks", () => {
  expect(isMarkdown("Only words.", "notes.md")).toBe(true);
  expect(isMarkdown("Only words.", "notes.txt")).toBe(false);
  expect(isMarkdown("# One\n\n**Bold** words.\n\n# Two\n\nMore.\n")).toBe(true);
});

test("what stands at its head says what the book is", () => {
  expect(read()).toMatchObject({ title: "The Long Road", author: "Anna Weaver", year: 1901 });
});

test("each kind of block is told apart", () => {
  const { blocks } = read();
  expect(blocks.map((b) => [b.k, b.cls || "", b.rows ? "" : said(b)])).toEqual([
    ["h", "", "One"],
    ["p", "", "It was dry and hot. He said “no” — twice, and went & sat down."],
    ["p", "quote", "A quoted line."],
    ["p", "item", "— first"],
    ["p", "item", "— second"],
    ["table", "", ""],
    ["hr", "", ""],
    ["h", "", "The Mill"],
    ["p", "", "See the river."],
    ["h", "", "Two"],
    ["p", "", "The end."],
  ]);
  expect(blocks.filter((b) => b.k === "h").map((b) => b.depth)).toEqual([0, 1, 0]);
  const table = blocks.find((b) => b.k === "table");
  expect(table?.rows.map((row) => row.map(said))).toEqual([
    ["Year", "Rain"],
    ["1900", "none"],
  ]);
});

test("its marks become italics, bold and a note", () => {
  const { blocks, notes } = read();
  const runs = blocks[1].runs!;
  expect(runs.find((r) => r.t === "dry")?.s).toBe(I);
  expect(runs.find((r) => r.t === "hot")?.s).toBe(B);
  const call = runs.find((r) => r.n)!;
  expect(notes.get(call.n!)!.map(said)).toEqual(["In August."]);
});
