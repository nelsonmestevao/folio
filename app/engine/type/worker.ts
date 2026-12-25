// The typesetter at its case, out of the way of the page you are reading (textbook.ts asks it): reads a text or an EPUB, sets
// it as a book, and hands back the PDF with a map of where everything went.

import type { Made, TextAbout, TextChoice } from "../types.ts";
import { Columns } from "./columns.ts";
import { Book, plainOf } from "./compose.ts";
import { readEpub } from "./epub.ts";
import { prepare } from "./load.ts";
import type { Pixels } from "./pdf.ts";
import type { Story } from "./story.ts";
import { CURIOS, lookFor, suggest } from "./styles.ts";
import { decodeText, noText, readTxt } from "./txt.ts";

/** What a book is wanted for. key: what it is kept by here; only: so many pages; cover: its picture too */
type Job = {
  id: number;
  pictured?: undefined;
  key: string;
  file?: { bytes: ArrayBuffer; name: string } | null;
  choice?: TextChoice | null;
  only?: number;
  cover?: boolean;
};
/** What comes from the page: a job, or a picture that was asked for. */
export type ToWorker = Job | { pictured: number; got: Pixels | null };
/** … and goes to it: a picture to unpack, how far it is, the book (need: send the file along), or what went wrong. */
export type FromWorker =
  | { picture: number; bytes: Uint8Array<ArrayBuffer>; type: string; id?: undefined }
  | { id: number; step: number }
  | { id: number; done: Made | { need: true } }
  | { id: number; failed: string };
// (this file runs in a worker; the app's types are a page's)
const send = postMessage as (message: FromWorker, transfer?: Transferable[]) => void;

async function get(name: string) {
  const r = await fetch(`/media/type/${name}`);
  if (!r.ok) throw new Error(`${name} is missing`);
  return r;
}
const bin = async (n: string) => new Uint8Array(await (await get(n + ".bin")).arrayBuffer());
const text = async (n: string) => (await get(n + ".txt")).text();

// ------------------------------------------------------------------ pictures (only the page can unpack them)
const asked = new Map<number, (got: Pixels | null) => void>();
let asks = 0;
function picture(bytes: Uint8Array<ArrayBuffer>, type: string): Promise<Pixels | null> {
  // a JPEG goes into the PDF as it is, unless it is far larger than a page needs
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes.length < 1.5e6) {
    for (let i = 2; i + 9 < bytes.length;) {
      if (bytes[i] !== 0xff) break;
      const m = bytes[i + 1];
      if (m >= 0xc0 && m <= 0xc2) {
        const h = (bytes[i + 5] << 8) | bytes[i + 6];
        const w = (bytes[i + 7] << 8) | bytes[i + 8];
        if (Math.max(w, h) > 2400) break;
        return Promise.resolve({ w, h, comps: bytes[i + 9], jpeg: bytes });
      }
      i += 2 + ((bytes[i + 2] << 8) | bytes[i + 3]);
    }
  }
  return new Promise((resolve) => {
    const n = ++asks;
    asked.set(n, resolve);
    const copy = bytes.slice();
    send({ picture: n, bytes: copy, type }, [copy.buffer]);
  });
}

// ------------------------------------------------------------------ the books at hand
const stories = new Map<string, Story>(); // key → story, the last few
async function storyOf(key: string, file: Job["file"], step: (share: number) => void) {
  let s = stories.get(key);
  if (!s) {
    if (!file) return null;
    const bytes = new Uint8Array(file.bytes);
    // (told by what is in it, not by its name)
    const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b;
    if (!zipped && noText(bytes)) throw new Error("no text");
    s = zipped ? await readEpub(bytes, { picture, step }) : readTxt(decodeText(bytes), file.name);
    s.kind = zipped ? "epub" : "txt";
    if (!s.blocks.length) throw new Error("empty");
  }
  stories.delete(key);
  stories.set(key, s);
  if (stories.size > 2) stories.delete(stories.keys().next().value!);
  return s;
}

/** What the shelf and the panel want to know about it. */
const about = (s: Story): TextAbout => ({
  kind: s.kind!,
  title: s.title,
  subtitle: s.subtitle || "",
  author: s.author || "",
  year: s.year || 0,
  lang: s.lang || "",
  suits: Object.keys(CURIOS).filter((k) => !CURIOS[k].hidden && CURIOS[k].suits(s)),
  best: suggest(s),
  notes: s.notes.size,
});

const LETTERS = /[\p{L}\p{N}]/gu;
/**
 * Where each line went, page by page: [block, letter (how many letters and figures of the block come before it), left,
 * right, base line] × lines, in points from the page's left and head.
 */
function mapOf(made: ReturnType<Book["make"] | Columns["make"]>, story: Story) {
  const texts = new Map<number, string>();
  const notes = [...story.notes.values()];
  const before = (i: number, at: number) => {
    // (below −999: a note's paragraph, compose.noteNumber)
    const b = i <= -1000 ? notes[Math.floor(-i / 1000) - 1]?.[-i % 1000] : story.blocks[i];
    if (!b || !b.runs) return 0;
    if (!texts.has(i)) texts.set(i, plainOf(b.runs));
    return (texts.get(i)!.slice(0, at).match(LETTERS) || []).length;
  };
  return {
    places: Float32Array.from(
      made.places.flatMap(([i, at]) => [i, at >= 1e9 ? 1e9 : before(i, at)]),
    ),
    lines: made.spots.map((q) =>
      Float32Array.from(q.flatMap(([i, at, a, b, y]) => [i, before(i, at), a, b, y])),
    ),
  };
}

async function set(
  { key, file, choice, only = 0, cover = false }: Job,
  step: (share: number) => void,
): Promise<Made | { need: true }> {
  const story = await storyOf(key, file, (x) => step(0.3 * x));
  if (!story) return { need: true };
  const look = lookFor(choice || {}, story);
  const { type, hyphens } = await prepare(look, story, { bin, text });
  const made = look.columnar
    ? new Columns(story, look, type).make({ only })
    : new Book(story, look, type, hyphens).make({ only, step: (x) => step(0.3 + 0.6 * x) });
  const pdf = await made.pdf.save();
  return {
    pdf,
    pages: made.pages,
    front: made.front,
    rtl: "rtl" in made && made.rtl,
    style: look.id,
    sheet: look.sheet || (look.paper ? { type: look.paper } : null),
    about: about(story),
    ...(only ? {} : { map: mapOf(made, story) }),
    ...(cover && story.cover && story.cover.bytes
      ? { cover: { type: story.cover.type, bytes: story.cover.bytes.slice() } }
      : {}),
  };
}

let line = Promise.resolve();
self.onmessage = ({ data }: MessageEvent<ToWorker>) => {
  if (data.pictured !== undefined) {
    asked.get(data.pictured)!(data.got);
    asked.delete(data.pictured);
    return;
  }
  const { id } = data;
  let told = 0;
  const step = (x: number) => {
    if (x - told < 0.04) return;
    told = x;
    send({ id, step: x });
  };
  line = line.then(async () => {
    try {
      const done = await set(data, step);
      send(
        { id, done },
        "need" in done ? [] : [done.pdf.buffer, ...(done.cover ? [done.cover.bytes.buffer] : [])],
      );
    } catch (err) {
      console.error("typesetter", err);
      send({ id, failed: (err instanceof Error && err.message) || String(err) });
    }
  });
};
