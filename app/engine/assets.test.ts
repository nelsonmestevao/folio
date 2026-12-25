import { expect, test } from "bun:test";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";

import { BINDINGS } from "./binding.ts";
import { PAPER_TYPES } from "./paper.ts";
import { TYPES } from "./type/styles.ts";

// The engine goes on without a picture or a typeface that doesn't load, so a wrong
// address would only show as a plain colour. Here each address must have its file.

const engine = import.meta.dir;
const files = join(engine, "../../priv/static");

const sources: Record<string, string> = {};
for (const path of new Bun.Glob("**/*.{js,ts}").scanSync(engine)) {
  if (!path.includes(".test.")) sources[path] = await Bun.file(join(engine, path)).text();
}

const components = join(engine, "../components");
const drawn = await Promise.all(
  [...new Bun.Glob("*.tsx").scanSync(components)]
    .filter((path) => !path.includes(".test."))
    .map((path) => Bun.file(join(components, path)).text()),
);

/** Every address of ours in the code, as it is written there. */
const addresses = new Set<string>();
for (const source of Object.values(sources)) {
  for (const [, address] of source.matchAll(
    /["'`](\/(?:media|fonts|icons|pdfjs)\/[^"'`]*)["'`]/g,
  )) {
    if (address) addresses.add(address);
  }
}

const papers = Object.entries(PAPER_TYPES);

/** What each address with a name left open is asked for with. */
const OPEN: Record<string, string[]> = {
  "/media/bindings/${k}.webp": Object.keys(BINDINGS),
  "/media/light/${id}.webp": ["sun", "rain"],
  "/media/light/${this.name}.webp": [
    "candle-front",
    "candle-table",
    "oil-front",
    "oil-table",
    "desk-front",
  ],
  "/media/paper/${name}.webp": papers.flatMap(([k, paper]) =>
    "skin" in paper ? [k, `${k}-skin`] : [k],
  ),
  "/media/type/${name}": typeFiles(),
  "/media/ui/${name}.webp": [...uiPictures()],
};

/** The files the typesetter reads: the faces, the packs of Chinese type and the patterns for hyphens. */
function typeFiles() {
  const type = Object.entries(sources).filter(([path]) => path.startsWith("type/"));
  const named = type.flatMap(([, source]) =>
    [...source.matchAll(/["']([a-z]+-[a-z])["']/g)].map(([, name]) => name),
  );
  const books = Object.keys(TYPES).flatMap((k) =>
    // (a typewriter has no italic)
    k === "courier" ? [`${k}-r`, `${k}-b`] : [`${k}-r`, `${k}-i`, `${k}-b`],
  );
  // (each line of han.txt is a pack)
  const packs = Array.from({ length: 36 }, (_, n) => [`song-${n}`, `kai-${n}`]).flat();
  const languages = ["en", "en-gb", "de", "de-1901", "la", "fr", "it", "grc", "el"];

  return [
    ...[...named, ...books, ...packs].map((name) => `${name}.bin`),
    ...languages.map((name) => `hyph-${name}.txt`),
    "han.txt",
  ];
}

/** The pictures of the interface, from the calls that name them. */
function uiPictures() {
  const names = new Set<string>();
  for (const source of [sources["pictures.ts"] ?? "", ...drawn]) {
    for (const [, name] of source.matchAll(/\b(?:tileOf|load)\(\s*["']([a-z]+)["']/g)) {
      if (name) names.add(name);
    }
  }
  return names;
}

const isThere = (address: string) => {
  const path = join(files, address);
  // (pdf.js gets folders)
  return existsSync(path) && statSync(path).isDirectory() === address.endsWith("/");
};

test("every address with a name left open is listed here, and the other way round", () => {
  const open = [...addresses].filter((address) => address.includes("${"));
  expect(open.sort()).toEqual(Object.keys(OPEN).sort());
});

test("the pictures of the interface are found", () => {
  expect([...uiPictures()].sort()).toEqual([
    "bindings",
    "boards",
    "faces",
    "lights",
    "papers",
    "skins",
    "tray",
  ]);
});

const all = [...addresses].flatMap(
  (address) => OPEN[address]?.map((name) => address.replace(/\$\{.*?\}/, name)) ?? [address],
);

test("every file in media/ has an address in the engine", () => {
  const there = [...new Bun.Glob("media/**/*").scanSync(files)]
    // (after a build for production, `mix phx.digest` has put copies beside them: .gitignore)
    .filter((path) => !/\.gz$|-[0-9a-f]{32}\.\w+$/.test(path))
    .map((path) => `/${path}`);
  expect(there.length).toBeGreaterThan(100);
  expect(there.filter((path) => !all.includes(path))).toEqual(["/media/type/LICENSES.txt"]);
});

test("every address in the engine has its file", () => {
  expect(all.length).toBeGreaterThan(100);
  expect(all.filter((address) => !isThere(address))).toEqual([]);
});

test("each pack of Chinese type has its line in han.txt", async () => {
  const lines = (await Bun.file(join(files, "media/type/han.txt")).text()).trimEnd().split("\n");
  expect(lines.length).toBe(36);
});
