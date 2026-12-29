import { expect, test } from "bun:test";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { Entries } from "./entries.ts";
import { Finder } from "./find.ts";
import * as greek from "./greek.ts";
import { scriptOf } from "./library.ts";
import { Volume } from "./volume.ts";

const AT = join(import.meta.dir, "../../../test/support/dictionaries/w-aig");
const bytes = new Uint8Array(gunzipSync(await Bun.file(join(AT, "words.bin")).bytes()));
const finder = new Finder(bytes, "aig");
const volume = new Volume(new Blob([await Bun.file(join(AT, "1.pdf")).arrayBuffer()]));
const wordsOf = (text: string) => {
  const found = finder.find(text);
  return found && { sure: found.sure, words: found.places.map((k) => finder.get(k).word) };
};

test("every word is found under itself, or one spelt the same", () => {
  for (let k = 0; k < finder.words; k++) {
    const { word, bare } = finder.get(k);
    expect([word, finder.find(word)?.sure]).toEqual([word, true]);
    expect(finder.known(finder.formOf(word)).map((i) => finder.get(i).bare)).toContain(bare);
  }
});

test("marks round a word make no difference", () => {
  const { word } = finder.get(100);
  expect(wordsOf(`“${word},”`)).toEqual(wordsOf(word));
});

test("a word that isn't there leads to where it would stand, and nothing to nothing", () => {
  expect(finder.find("qqqqq")).toMatchObject({ sure: false });
  expect(finder.find("zzzzzzz")!.places[0]).toBeLessThan(finder.words);
  expect(finder.find("—")).toBeNull();
  expect(finder.find("")).toBeNull();
});

test("what begins with some letters", () => {
  const found = finder.begin("ba", 5);
  expect(found).toHaveLength(5);
  for (const k of found) expect(finder.get(k).bare).toStartWith("ba");
  expect(finder.begin("qqq", 5)).toEqual([]);
});

test("an entry stands on the page that the list names", async () => {
  const entries = new Entries(finder);
  let [right, all] = [0, 0];
  for (let k = 0; k < finder.words; k += 25) {
    const { vol, page, word } = finder.place(k);
    const { lead, from } = finder.head.vols[vol];
    const n = lead + page - from + 1;
    for await (const read of volume.pages(n, n)) {
      expect(read.str).toContain(word);
      all++;
      if (entries.parts(vol, read).includes(k)) right++;
    }
  }
  expect(right).toBe(all);
});

test("Greek in any accents, and typed in Latin letters", () => {
  expect(greek.formOf("λόγον,")).toBe("λόγον");
  expect(greek.formOf("τὸν")).toBe("τόν");
  expect(greek.bareOf("Ἑλλάς")).toBe("ελλασ");
  expect(greek.typed("logos")).toContain("λογοσ");
});

test("a word's script", () => {
  expect(["“word", "λόγος", "слово", "語", "12", ""].map(scriptOf)).toEqual([
    "Latin",
    "Greek",
    "Cyrillic",
    "Han",
    "",
    "",
  ]);
});
