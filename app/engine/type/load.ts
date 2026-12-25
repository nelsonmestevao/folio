// What a book needs before it can be set: its faces, the packs of Chinese type its signs are in, where its words may be cut.

import { Case, Face, isHan, openFace } from "./faces.ts";
import type { ReadBytes } from "./faces.ts";
import { type Hyphens, hyphensFor } from "./hyphen.ts";
import type { Run, Story } from "./story.ts";
import type { ColumnLook, FaceNames, PageLook } from "./styles.ts";

/** Reads a file of /media/type as text. */
type ReadText = (name: string) => Promise<string>;

/** Every sign the book has (code points). */
export function signsOf(story: Story) {
  const set = new Set<number>();
  const take = (t: string | undefined) => {
    for (const c of (t || "").normalize("NFC")) set.add(c.codePointAt(0)!);
  };
  const runs = (rs: Run[] | undefined) => {
    for (const r of rs || []) take(r.t);
  };
  take(
    story.title +
      story.author +
      (story.subtitle || "") +
      "0123456789.·" +
      (story.han ? "目錄註〇一二三四五六七八九十百「」『』" : ""),
  );
  for (const b of story.blocks) {
    runs(b.runs);
    for (const row of b.rows || []) for (const c of row) runs(c.runs);
    runs(b.cap);
  }
  for (const n of story.notes.values()) for (const b of n) runs(b.runs);
  return set;
}

/** The packs: sign → the number of the one it is in */
let index: Promise<Map<number, number>> | null = null;
/** The Chinese signs among them, each with the face (a pack) it is in. */
async function hanFor(kind: string, signs: Iterable<number>, bin: ReadBytes, text: ReadText) {
  index =
    index ||
    text("han").then((t) => {
      const m = new Map<number, number>();
      t.split("\n").forEach((l, n) => {
        for (const c of l) m.set(c.codePointAt(0)!, n);
      });
      return m;
    });
  index.catch(() => (index = null));
  const at = await index;
  const need = new Map<number, number[]>();
  for (const c of [...signs, 0x3001, 0x3002, 0xff0c])
    if (at.has(c)) need.set(at.get(c)!, [...(need.get(at.get(c)!) || []), c]);
  const out = new Map<number, Face>();
  await Promise.all(
    [...need].map(async ([n, cs]) => {
      const f = await openFace(`${kind}-${n}`, bin);
      for (const c of cs) if (f.has(c)) out.set(c, f);
    }),
  );
  return out;
}

/**
 * { type (Case), hyphens (lang) => … } for a look (styles.ts) and a story. bin(name), text(name): the files' contents, from
 * /media/type.
 */
export async function prepare(
  look: PageLook | ColumnLook,
  story: Story,
  { bin, text }: { bin: ReadBytes; text: ReadText },
) {
  const f: FaceNames = look.faces || {};
  const open = (n: string | null | undefined) => (n ? openFace(n, bin) : null);
  const signs = signsOf(story);
  const han = story.han || [...signs].some(isHan);
  const [r, i, b, d, db, greek, init, song, kai] = await Promise.all([
    openFace(f.r || "garamond-r", bin),
    open(f.i),
    open(f.b),
    open(f.d),
    open(f.db),
    open(f.greek),
    open(f.init),
    han ? hanFor(look.han0 || "song", signs, bin, text) : null,
    han && story.han && look.han0 !== "kai" ? hanFor("kai", signs, bin, text) : null,
  ]);
  // (a sign the brush never learnt is taken from type, and the other way round)
  if (song) {
    const gone = [...signs].filter((c) => isHan(c) && !song.has(c));
    if (gone.length)
      for (const [c, x] of await hanFor(look.han0 === "kai" ? "song" : "kai", gone, bin, text))
        if (!song.has(c)) song.set(c, x);
  }
  const holes = new Set([...(f.holes || "")].map((c) => c.codePointAt(0)!));
  const has = (c: number) =>
    ([r, i, b, greek].some((x) => x && x.has(c)) && !holes.has(c)) || (song && song.has(c));
  // (what only stands in for a rare sign may be out of reach without a network: the book is set without it)
  const maybe = (n: string) => openFace(n, bin).catch(() => null);
  const own = (await Promise.all((f.spare || []).map(maybe))).filter((x) => x !== null);
  const lost = [...signs].filter(
    (c) =>
      c > 0x20 &&
      !has(c) &&
      !own.some((x) => x.has(c)) &&
      !/[\p{M}\p{Cf}\p{Z}]/u.test(String.fromCodePoint(c)),
  );
  const spare =
    lost.length || holes.size ? [...own, await maybe("noto-r")].filter((x) => x !== null) : own;
  if (lost.some((c) => c >= 0x590 && c < 0x600) || lost.some((c) => c >= 0xfb1d && c < 0xfb50))
    spare.push(...[await maybe("hebrew-r")].filter((x) => x !== null));
  if (lost.some((c) => c >= 0x600 && c < 0x700))
    spare.push(...[await maybe("arabic-r")].filter((x) => x !== null));
  const pats = new Map<string, Hyphens | null>();
  if (look.hyphens !== false) {
    const langs = new Set([story.lang, story.greek || greek ? "grc" : ""].filter(Boolean));
    for (const l of langs) pats.set(l, await hyphensFor(l, (x) => text("hyph-" + x)));
  }
  return {
    type: new Case({
      r,
      i,
      b,
      d,
      db,
      greek,
      greekScale: f.greekScale,
      init,
      spare,
      han: song,
      kai,
      plain: f.plain,
      holes: f.holes,
      roman: f.roman,
      mono: f.mono,
    }),
    hyphens: (l: string) => pats.get(l) || null,
  };
}
