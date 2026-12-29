// The dictionaries there are, those the server has, and which of them suits a word. Somebody who is signed in adds one, and
// the server fetches it for everyone (Folio.Dictionaries). From the server it comes here a part at a time, when it is asked
// for: its words, and the volume with the word. What came is kept in the browser (files.ts).
import { dictionariesQuery, dictionaryListQuery, ServerError } from "../../lib/queries.ts";
import { queryClient } from "../../lib/query-client.ts";
import * as files from "./files.ts";
import type { Dict } from "./types.ts";

/** How well a dictionary suits a word (1: the best), and whether the server has it */
export type Suited = { d: Dict; k: number; here: boolean };
/** A part of a dictionary: its words, or a volume's number, from 1 */
export type Part = "words" | number;
/** Hears how much has come (0 … 1) */
export type Step = (share: number) => void;

/** All of them. */
export const index = () => queryClient.fetchQuery(dictionaryListQuery);
export const sizeOf = (d: Dict) => d.words + d.vols.reduce((a, b) => a + b, 0);

/** Those that a word can be looked up in. */
export async function usable() {
  const added = await queryClient.fetchQuery(dictionariesQuery);
  const ready = new Set(added.filter((x) => x.state === "ready").map((x) => x.id));
  return (await index()).filter((d) => ready.has(d.id));
}

// ------------------------------------------------------------------ their files
const coming = new Map<string, { file: Promise<Blob>; steps: Set<Step>; share: number }>();

/** One part of a dictionary, from here or from the server. */
export async function part(d: Dict, which: Part, step?: Step | null): Promise<Blob> {
  const had = await files.get(d, which);
  if (had) return had;
  const key = files.keyOf(d, which);
  let job = coming.get(key);
  if (!job) {
    const steps = new Set<Step>();
    const mine = { file: null as unknown as Promise<Blob>, steps, share: 0 };
    mine.file = bring(d, which, (share) => {
      mine.share = share;
      for (const tell of steps) tell(share);
    }).finally(() => coming.delete(key));
    coming.set(key, (job = mine));
  }
  if (step) {
    job.steps.add(step);
    step(job.share);
  }
  return job.file;
}

async function bring(d: Dict, which: Part, step: Step) {
  const size = which === "words" ? d.words : d.vols[which - 1];
  const away = (error: unknown) => {
    throw new ServerError("The server could not be reached.", 0, [], error);
  };
  const answer = await fetch(`/dictionaries/${d.id}/${d.v}/${which}`).catch(away);
  if (!answer.ok) throw new ServerError(`The server answered ${answer.status}.`, answer.status);
  const bits: Uint8Array<ArrayBuffer>[] = [];
  let came = 0;
  const reader = answer.body!.getReader();
  for (;;) {
    const { done, value } = await reader.read().catch(away);
    if (done) break;
    bits.push(value);
    step(Math.min(1, (came += value.length) / size));
  }
  if (came !== size) away(new Error(`${came} bytes of ${size}`));
  const blob = new Blob(bits, {
    type: which === "words" ? "application/gzip" : "application/pdf",
  });
  await files.put(d, which, blob);
  return blob;
}

/** … only if it is here already. */
export const partHere = files.get;

// ------------------------------------------------------------------ which suits a text
const SCRIPTS = [
  "Latin",
  "Greek",
  "Cyrillic",
  "Han",
  "Hiragana",
  "Katakana",
  "Hangul",
  "Arabic",
  "Hebrew",
  "Devanagari",
  "Bengali",
  "Gurmukhi",
  "Gujarati",
  "Oriya",
  "Tamil",
  "Telugu",
  "Kannada",
  "Malayalam",
  "Sinhala",
  "Thai",
  "Lao",
  "Tibetan",
  "Myanmar",
  "Khmer",
  "Georgian",
  "Armenian",
  "Ethiopic",
  "Coptic",
  "Syriac",
  "Gothic",
  "Cherokee",
  "Mongolian",
  "Canadian_Aboriginal",
  "Tifinagh",
  "Thaana",
  "Glagolitic",
  "Runic",
  "Cuneiform",
  "Egyptian_Hieroglyphs",
  "Javanese",
  "Balinese",
  "Avestan",
  "Old_Persian",
  "Ugaritic",
  "Phoenician",
  "Old_Italic",
  "Linear_B",
  "Meetei_Mayek",
  "Ol_Chiki",
  "Nko",
  "Yi",
  "Chakma",
  "Ahom",
  "New_Tai_Lue",
  "Tai_Le",
  "Tai_Tham",
  "Tai_Viet",
  "Caucasian_Albanian",
  "Tangut",
  "Kayah_Li",
  "Cham",
  "Buginese",
  "Sundanese",
  "Tagalog",
  "Batak",
  "Lepcha",
  "Limbu",
  "Lisu",
  "Vai",
  "Bamum",
  "Adlam",
  "Osage",
  "Osmanya",
  "Deseret",
  "Shavian",
  "Ogham",
  "Old_Turkic",
  "Old_Hungarian",
  "Old_Permic",
  "Manichaean",
  "Mandaic",
  "Samaritan",
  "Imperial_Aramaic",
  "Old_South_Arabian",
  "Old_North_Arabian",
  "Lycian",
  "Lydian",
  "Carian",
  "Cypriot",
  "Linear_A",
  "Brahmi",
  "Kharoshthi",
  "Kaithi",
  "Grantha",
  "Tirhuta",
  "Sharada",
  "Siddham",
  "Syloti_Nagri",
  "Newa",
  "Miao",
  "Bopomofo",
  "Hanunoo",
  "Rejang",
  "Saurashtra",
  "Phags_Pa",
  "Elbasan",
  "Palmyrene",
  "Nabataean",
].map((s): [string, RegExp] => [s, new RegExp(`\\p{Script=${s}}`, "u")]);
/** What a word is written in: the script of its first letter. */
export function scriptOf(text: string) {
  const c = (text.match(/\p{L}/u) || [""])[0];
  return c ? (SCRIPTS.find(([, r]) => r.test(c)) || [""])[0] : "";
}

const words = new WeakMap<Dict, Set<string>>();
function littleWords(d: Dict) {
  let set = words.get(d);
  if (!set) words.set(d, (set = new Set((d.often || "").split(" ").filter(Boolean))));
  return set;
}

/** How often each dictionary's commonest words stand in a text, a word more if fewer languages have it. */
function weigh(dicts: Dict[], text: string) {
  const share = new Map<string, number>();
  for (const d of dicts) for (const w of littleWords(d)) share.set(w, (share.get(w) || 0) + 1);
  const count = new Map<string, number>();
  // (without the accents and vowel signs that books leave out, or not: the lists are without)
  text = text
    .normalize("NFD")
    .replace(
      /[\u064b-\u0652\u0670\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5]|(?<=\p{Script=Cyrillic})[\u0300\u0301]/gu,
      "",
    )
    .normalize("NFC");
  for (const w of text.toLowerCase().match(/[\p{L}\p{M}]+/gu) || [])
    if (share.has(w)) count.set(w, (count.get(w) || 0) + 1);
  const all = Math.log(1 + dicts.length);
  // (Chinese and Japanese put no space between words: they are told by their signs)
  const share2 = (re: RegExp) =>
    (text.match(re) || []).length / Math.max(1, (text.match(/\p{L}/gu) || []).length);
  const east =
    share2(/[\u3040-\u30ff]/g) > 0.04
      ? "ja"
      : share2(/[\uac00-\ud7a3]/g) > 0.2
        ? "ko"
        : share2(/\p{Script=Han}/gu) > 0.5
          ? "zh"
          : "";
  if (east) return new Map(dicts.map((d): [Dict, number] => [d, d.code === east ? 1 : 0]));
  // … and how many letters of the text its language doesn't have
  const abc = new Map<string, number>();
  for (const c of text.toLowerCase().match(/\p{L}/gu) || []) abc.set(c, (abc.get(c) || 0) + 1);
  const letters = [...abc.values()].reduce((a, b) => a + b, 0) || 1;
  const strange = (d: Dict) => {
    if (!d.letters) return 0;
    let n = 0;
    for (const [c, k] of abc) if (!d.letters.includes(c)) n += k;
    return n / letters;
  };
  return new Map(
    dicts.map((d): [Dict, number] => [
      d,
      [...littleWords(d)].reduce(
        (n, w) => n + (count.get(w) || 0) * (0.35 + all - Math.log(share.get(w)!)),
        0,
      ) * Math.exp(-60 * strange(d)),
    ]),
  );
}

/**
 * The dictionaries for a word with these lines around it, the likeliest first: [{ d, k: how well it suits (1: the best), here }].
 * chosen: the ids somebody has picked before, the last one first.
 */
export async function suited(
  word: string,
  around: string,
  chosen: string[] = [],
): Promise<Suited[]> {
  const script = scriptOf(word);
  if (!script) return [];
  const dicts = (await index()).filter((d) => d.scripts.includes(script));
  const w = weigh(dicts, around);
  // (two dictionaries of one language suit alike)
  for (const d of dicts)
    for (const e of dicts) if (e.code === d.code && w.get(e)! > w.get(d)!) w.set(d, w.get(e)!);
  const most = Math.max(...w.values(), 0);
  const here = new Set((await usable()).map((d) => d.id));
  const rank = (d: Dict) =>
    (chosen.indexOf(d.id) >= 0 ? 0.3 - 0.01 * chosen.indexOf(d.id) : 0) + (d.first ? 0.2 : 0);
  return dicts
    .map((d) => ({ d, k: most ? w.get(d)! / most : 0, here: here.has(d.id) }))
    .sort((a, b) => b.k + rank(b.d) - a.k - rank(a.d) || b.d.n - a.d.n);
}

/** … and for a word that stands alone: those whose language has all of its letters; yours before the others, the large before the small. */
export async function likely(word: string) {
  const all = await suited(word, word);
  const own = (navigator.languages || []).map((l) => l.split("-")[0]);
  const abc = new Set(word.toLowerCase().normalize("NFC").match(/\p{L}/gu) || []);
  const fits = all.filter(({ d }) => !d.letters || [...abc].every((c) => d.letters!.includes(c)));
  const rank = ({ d, k }: Suited) =>
    (d.first ? 4 : 0) +
    (own.includes(d.code) ? 2 : 0) +
    k -
    (/^(?:small|mul)$/.test(d.code) || /^w-(?:small|mul)$/.test(d.id) ? 8 : 0);
  return (fits.length ? fits : all)
    .sort((a, b) => rank(b) - rank(a) || b.d.n - a.d.n)
    .map(({ d, here }) => ({ d, here }));
}
