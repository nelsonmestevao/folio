import { expect, test } from "bun:test";

import { zip } from "../zip.ts";
import { readEpub, readEpubMeta } from "./epub.ts";
import { I } from "./faces.ts";
import { said } from "./gather.ts";

const page = (body: string) =>
  `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>x</title><link rel="stylesheet" href="../style.css"/></head><body>${body}</body></html>`;

const FILES: Record<string, string | Uint8Array<ArrayBuffer>> = {
  mimetype: "application/epub+zip",
  "META-INF/container.xml": `<container><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
  "OPS/book.opf": `<package xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:opf="http://www.idpf.org/2007/opf"><metadata>
    <dc:title>The Long Road</dc:title><dc:creator opf:role="aut">Weaver, Anna</dc:creator>
    <dc:contributor opf:role="trl">Bell, Tom</dc:contributor>
    <dc:language>en</dc:language><dc:date>1901-05-01</dc:date><dc:publisher>Mill &amp; Son</dc:publisher></metadata>
    <manifest>
      <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
      <item id="one" href="text/one.xhtml" media-type="application/xhtml+xml"/>
      <item id="two" href="text/two%20b.xhtml" media-type="application/xhtml+xml"/>
      <item id="css" href="style.css" media-type="text/css"/>
      <item id="mill" href="mill.png" media-type="image/png" properties="cover-image"/>
    </manifest>
    <spine><itemref idref="one"/><itemref idref="two"/></spine></package>`,
  "OPS/nav.xhtml": page(
    `<nav epub:type="toc"><ol><li><a href="text/one.xhtml">One</a></li><li><a href="text/two%20b.xhtml#start">Two</a></li></ol></nav>`,
  ),
  "OPS/style.css": ".it { font-style: italic } .off { display: none }",
  "OPS/text/one.xhtml": page(
    `<h1>One</h1><p>The road was <span class="it">dry</span> and the day was hot,<a epub:type="noteref" href="#n1">1</a> and nobody spoke.</p>
     <p class="off">Not to be read.</p><p><img src="../mill.png" alt="The mill"/></p>
     <aside epub:type="footnote" id="n1"><p>In August.</p></aside>`,
  ),
  "OPS/text/two b.xhtml": page(
    `<h1 id="start">Two</h1><blockquote><p>Run to sea.</p></blockquote><p>That was the end of it.</p>`,
  ),
  "OPS/mill.png": Uint8Array.from([0x89, 0x50, 0x4e, 0x47]),
};

const epub = async (files = FILES) => {
  const blob = await zip(Object.entries(files).map(([name, b]) => ({ name, blob: new Blob([b]) })));
  return new Uint8Array(await blob.arrayBuffer());
};

test("what an EPUB says about itself", async () => {
  expect(await readEpubMeta(await epub())).toMatchObject({
    title: "The Long Road",
    author: "Anna Weaver",
    others: [["trl", "Tom Bell"]],
    lang: "en",
    year: 1901,
    publisher: "Mill & Son",
    cover: { href: "OPS/mill.png", type: "image/png", bytes: FILES["OPS/mill.png"] },
  });
});

test("its files become one story, with its note and its picture", async () => {
  const asked: string[] = [];
  const story = await readEpub(await epub(), {
    picture: async (_, type) => {
      asked.push(type);
      return { w: 300, h: 200, grey: new Uint8Array(60_000) };
    },
  });
  expect(story.blocks.map((b) => [b.k, b.cls || "", said(b)])).toEqual([
    ["h", "", "One"],
    ["p", "", "The road was dry and the day was hot, and nobody spoke."],
    ["img", "", ""],
    ["h", "", "Two"],
    ["p", "quote", "Run to sea."],
    ["p", "", "That was the end of it."],
  ]);
  const runs = story.blocks[1].runs!;
  expect(runs.find((r) => r.t === "dry")?.s).toBe(I);
  expect(story.notes.get(runs.find((r) => r.n)!.n!)!.map(said)).toEqual(["In August."]);
  expect(asked).toEqual(["image/png"]);
  expect(story.images.get("OPS/mill.png")).toMatchObject({ w: 300, h: 200 });
});

test("of two headings in a row that the contents don't name, the second stands as deep as the first", async () => {
  const files = {
    ...FILES,
    "OPS/text/one.xhtml": page(
      `<h1>One</h1><p>The road was dry.</p><h2>The mill</h2><h3>In the morning</h3><p>Nobody spoke.</p>`,
    ),
  };
  const story = await readEpub(await epub(files));
  const heads = story.blocks.filter((b) => b.k === "h");
  expect(heads.map((b) => [said(b), b.lvl, !!b.join])).toEqual([
    ["One", 0, false],
    ["The mill", 1, false],
    // (level 0 is the size of a chapter's opening, which no heading inside one has)
    ["In the morning", 1, true],
    ["Two", 0, false],
  ]);
});

test("a picture that can't be read is left out", async () => {
  const story = await readEpub(await epub());
  expect(story.blocks.some((b) => b.k === "img")).toBe(false);
});

test("a locked book and a file that is no book are turned away", async () => {
  const locked = {
    ...FILES,
    "META-INF/encryption.xml":
      '<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/></EncryptedData></encryption>',
  };
  await expect(readEpub(await epub(locked))).rejects.toThrow("locked");
  await expect(readEpub(await epub({ "a.txt": "a" }))).rejects.toThrow("no book in it");
});
