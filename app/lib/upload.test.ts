import { expect, test } from "bun:test";

import type { BookMeta } from "../engine/types.ts";
import { fingerprintOf, mapFrom, mapToJson, metaFor, outlineFor, tooLarge } from "./upload";

const meta: BookMeta = {
  id: "b1",
  title: "The Lamps",
  author: "",
  pages: 3,
  aspect: 0.7,
  size: 10,
  fileName: "lamps.pdf",
  addedAt: 1,
  openedAt: 2,
  spread: 1,
  bookmarks: [1],
  pageTone: "#ffffff",
  toneV: 2,
  inner: 1,
  shelf: "s",
  fingerprint: "x",
  look: { cloth: "#000000", ink: "#ffffff", accent: "#ff0000", coverMode: "cloth" },
};

test("only what the server knows goes out", () => {
  expect(
    metaFor({ ...meta, coverV: 2, cut: 1, text: { style: "plain", at: { 1: [0, 0] } } }),
  ).toEqual({
    title: "The Lamps",
    author: "",
    pages: 3,
    aspect: 0.7,
    fileName: "lamps.pdf",
    outline: [],
    look: meta.look,
    coverV: 2,
    cut: 1,
    text: { style: "plain" },
  });
});

test("a paper with more to it is sent by its name", () => {
  const text = { style: "plain", sheet: { type: "laid", gsm: 90 } };
  expect(metaFor({ ...meta, text }).text).toEqual({ style: "plain", sheet: { type: "laid" } });
});

test("fields that the server does not know stay out of a look and a text", () => {
  // (what someone wrote into a backup)
  const look = { ...meta.look, glitter: 1 };
  const text = { style: "plain", glitter: 1, choice: { glitter: 1 } } as BookMeta["text"];
  const out = metaFor({ ...meta, look, text });
  expect(out.look).toEqual(meta.look);
  expect(out.text).toEqual({ style: "plain", choice: {} });
});

test("long names are cut by letters, and a letter of two units stays whole", () => {
  const out = metaFor({
    ...meta,
    title: "😀".repeat(1001),
    author: "a".repeat(2000),
    fileName: "x".repeat(600) + ".pdf",
    outline: [
      { title: "b".repeat(1200), page: 1, depth: 14 },
      { title: " \0 ", page: 2, depth: 0 },
    ],
  });
  expect(out.title).toBe("😀".repeat(1000));
  expect(out.author).toHaveLength(1000);
  expect(out.fileName).toHaveLength(500);
  expect(out.fileName).toEndWith(".pdf");
  expect(out.outline).toEqual([{ title: "b".repeat(1000), page: 1, depth: 10 }]);
});

test("a line of the contents that leads nowhere real leads nowhere, and does not hold up the book", () => {
  const line = (page: number | null) => ({ title: "One", page, depth: 0 });
  const outline = [
    line(0),
    line(-3),
    line(1.5),
    line(Number.NaN),
    line(200_000),
    line(null),
    line(7),
  ];
  expect(metaFor({ ...meta, outline }).outline.map((o) => o.page)).toEqual([
    null,
    null,
    null,
    null,
    null,
    null,
    7,
  ]);
});

test("contents that anyone can have written are cleaned", () => {
  const evil = '"><img>';
  expect(
    outlineFor([
      { title: "One", page: evil, depth: evil },
      { title: 7 },
      null,
      evil,
      { title: "Two", page: 2, depth: 1 },
    ]),
  ).toEqual([
    { title: "One", page: null, depth: 0 },
    { title: "Two", page: 2, depth: 1 },
  ]);
  for (const none of [null, undefined, evil, {}]) expect(outlineFor(none)).toEqual([]);
});

test("a title with half a letter in it loses that half", () => {
  expect(metaFor({ ...meta, title: "a\ud83d" }).title).toBe("a");
});

test("a book without a title is called by its file", () => {
  expect(metaFor({ ...meta, title: "  " }).title).toBe("lamps.pdf");
});

test("the fingerprint is the SHA-256 that the server works out", async () => {
  expect(await fingerprintOf(new Blob(["abc"]))).toBe(
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});

test("a line map goes to JSON and back with its lengths", () => {
  const map = { places: Float32Array.of(0, 1), lines: [Float32Array.of(1, 2, 3, 4, 5.5)] };
  const json = mapToJson(map);
  expect(json).toBe('{"places":[0,1],"lines":[[1,2,3,4,5.5]]}');
  expect(mapFrom(json)).toEqual(map);
});

test("the maps of old backups, with numbers for keys, are read too", () => {
  const map = { places: Float32Array.of(0, 1), lines: [Float32Array.of(1, 2, 3, 4, 5.5)] };
  expect(mapFrom(JSON.stringify(map))).toEqual(map);
  expect(JSON.stringify(map)).toContain('{"0":0'); // (that is what such a backup has)
});

test("a map that makes no sense is no map", () => {
  for (const bad of ["{", "null", "{}", '{"places":[],"lines":3}', '{"places":["a"],"lines":[]}'])
    expect(mapFrom(bad)).toBeNull();
});

test("a file over its limit is named before anything is sent", () => {
  const large = (size: number) => ({ size }) as Blob;
  expect(tooLarge({ pdf: large(200 * 2 ** 20) })).toBeNull();
  expect(tooLarge({ pdf: large(200 * 2 ** 20 + 1) })).toMatch(/200 MB/);
  expect(tooLarge({ pdf: large(1), source: large(51 * 2 ** 20) })).toMatch(/50 MB/);
});
