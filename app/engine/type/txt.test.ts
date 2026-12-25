import { expect, test } from "bun:test";

import { I } from "./faces.ts";
import { said } from "./gather.ts";
import { quoted, readTxt, tidy, tongue } from "./txt.ts";

/** Lines cut at seventy letters, as someone who types a book cuts them. */
const typed = (text: string, wide = 70) => {
  const lines = [""];
  for (const word of text.split(" ")) {
    const line = lines[lines.length - 1];
    if (line && line.length + 1 + word.length > wide) lines.push(word);
    else lines[lines.length - 1] = line ? `${line} ${word}` : word;
  }
  return lines.join("\n");
};

const NOON =
  'The rain had stopped before noon, and the road to the village was dry again. We walked slowly, for the _old_ man was tired -- he had come from the coast -- and nobody said "stop" until the first houses came in sight behind the trees.';
const MILL =
  "Nobody had lived in the mill since the winter of the flood. Its wheel hung over the water, black with moss, and the children of the village dared one another to climb it when their mothers were not looking.";
const NIGHT =
  "At night the lamps were lit early. The innkeeper brought bread and a jug of thin wine, sat down with us at the long table without being asked, and began to tell what he knew of the river and of the men it had taken.";
// (two or three lines beside a verse could be verse too)
const LONG = `${NIGHT} ${MILL}`;

const BOOK = `The Long Road

by Anna Weaver



CHAPTER I

${typed(NOON)}

${typed(MILL)}

${typed(NIGHT)}



CHAPTER II

${typed(NOON)}

${typed(LONG)}

        O river, river, run to sea,
        And carry something home for me;
        The mill is still, the wheel is dry,
        And no one asks the water why.

${typed(LONG)}

${typed(MILL)}
`;

test("a typed text becomes a title, chapters and paragraphs", () => {
  const story = readTxt(BOOK, "road.txt");
  expect(story).toMatchObject({ title: "The Long Road", author: "Anna Weaver", lang: "en" });

  const heads = story.blocks.filter((b) => b.k === "h");
  expect(heads.map(said)).toEqual(["CHAPTER I", "CHAPTER II"]);
  expect(heads.every((h) => h.open && h.depth === 0)).toBe(true);

  // the lines run on, and only the verse keeps its own
  const prose = story.blocks.filter((b) => b.k === "p" && b.cls !== "verse");
  expect(prose.map(said)).toEqual([NOON, MILL, NIGHT, NOON, LONG, LONG, MILL].map(asPrinted));
  const verse = story.blocks.filter((b) => b.cls === "verse");
  expect(verse.map((b) => said(b))).toEqual([
    "O river, river, run to sea,",
    "And carry something home for me;",
    "The mill is still, the wheel is dry,",
    "And no one asks the water why.",
  ]);
});

const asPrinted = (t: string) =>
  t.replace(/_/g, "").replace(/ -- /g, " — ").replace('"stop"', "“stop”");

test("what stands between underscores is in italics", () => {
  const [, first] = readTxt(BOOK, "road.txt").blocks;
  expect(first.runs!.filter((r) => r.s === I).map((r) => r.t)).toEqual(["old"]);
});

test("a text without a title is called by its file's name", () => {
  expect(readTxt(`${typed(MILL)}\n\n${typed(NIGHT)}\n`, "the_old_mill.txt").title).toMatch(
    /old mill/i,
  );
});

test("the language is told by its small words", () => {
  expect(tongue(NOON).lang).toBe("en");
  expect(tongue("Der Müller und die Frau, das ist nicht von mir, und ich bin es auch").lang).toBe(
    "de",
  );
  expect(tongue("μῆνιν ἄειδε θεὰ Πηληϊάδεω Ἀχιλῆος").lang).toBe("grc");
  expect(tongue("學而時習之不亦說乎").lang).toBe("zh");
});

test("quotation marks and dashes are put as a printer has them", () => {
  expect(quoted(`"It's his," she said, "and 'tis late."`)).toBe(
    "“It’s his,” she said, “and ’tis late.”",
  );
  expect(quoted('Er sagte: "Nein."', "de")).toBe("Er sagte: „Nein.“");
  expect(tidy("1914-1918 -- and then...")).toBe("1914–1918 — and then…");
});
