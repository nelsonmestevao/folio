// Your books in one file, to keep somewhere safe or take to another device: a ZIP with every PDF as it is (it can be
// opened without Folio, too), the texts and EPUBs books were made from here, and library.json with everything Folio knows about them: titles, covers, shelves, where
// you were, bookmarks, all you marked and wrote, and the settings. Bringing one back never takes anything away.
import { bookmarksOf, isColour, safeLook } from "../lib/local-books.ts";
import { shorten } from "../lib/messages.ts";
import { marksFromBackup, tooFull } from "../lib/notes.ts";
import { fingerprintOf, mapFrom, mapToJson, outlineFor } from "../lib/upload.ts";
import { loadShelves, saveShelves, type Shelf } from "./arrange.ts";
import { fromOf, relay } from "./leaves.ts";
import { openPdf } from "./pdfdoc.ts";
import * as store from "./store.ts";
import { carry, setAlike } from "./textbook.ts";
import { chooseLook } from "./textures.ts";
import type { BookMeta, Marks, PlaceMap, Stroke } from "./types.ts";
import { unzip, zip } from "./zip.ts";

/** What a book was made from, as paths in the file. */
type MadePaths = { src: string; srcName: string; map?: string };
/** by: who added it, as the server knows them. Older backups don't say. */
type BackedUp = BookMeta & { file: string; made?: MadePaths; by?: string | null };
/** library.json. (Whoever brings a file back may have changed it.) */
type Library = {
  folio: number;
  made: string;
  books: BackedUp[];
  marks?: Record<string, [page: number, strokes: Stroke[]][]>;
  shelves?: Shelf[];
  settings?: Record<string, string>;
};
export type Backup = { parts: Map<string, Blob>; lib: Library };
type Step = (i: number, n: number, title: string) => void;

const VERSION = 1;
// (what is kept of a book here, folio.book.…, is with the book itself)
const NOT_KEPT = /^folio\.(hint\.|test|book\.)/;

/** The books that go into your backup: those you added, opened in this browser or wrote in. The shelf has everyone's. */
export function yoursOf(metas: BookMeta[]) {
  const marked = store.countMarks();
  return metas.filter(
    (m) => m.canEdit || m.openedAt || marked.has(m.id) || m.bookmarkCount || m.bookmarks?.length,
  );
}

/** → a File. `step(i, n, title)` as it goes. */
export async function makeBackup(metas: BookMeta[], step: Step = () => {}) {
  const files: { name: string; blob: Blob; title: string }[] = [];
  const books: BackedUp[] = [];
  const marks: NonNullable<Library["marks"]> = {};
  const names = new Set<string>();
  for (const m of metas) {
    const kept = await store.getMade(m.id);
    if (!kept || !kept.blob) continue;
    const pdf = kept.blob;
    const base =
      [m.author, m.title]
        .filter(Boolean)
        .join(" - ")
        // eslint-disable-next-line no-control-regex -- a file name can hold none of these
        .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 110) || m.id;
    let name = base;
    for (let k = 2; names.has(name.toLowerCase()); k++) name = `${base} (${k})`;
    names.add(name.toLowerCase());
    const cover = await store.getCover(m.id);
    files.push({ name: `PDFs/${name}.pdf`, blob: pdf, title: m.title });
    if (cover) files.push({ name: `covers/${m.id}.jpg`, blob: cover, title: m.title });
    await store.loadBookmarks(m);
    // (what the server says of a book for whoever asks is no part of it)
    const { canEdit: _, markedPages: _1, bookmarkCount: _2, ...meta } = m;
    const outline = m.outline ?? (await store.getOutline(m.id));
    const book: BackedUp = { ...meta, outline, file: `PDFs/${name}.pdf`, by: store.addedBy(m.id) };
    if (kept.src) {
      // (what it was made from, and where each line of it stands: to be set again in another way)
      const ext = (kept.srcName.match(/\.\w+$/) || [".txt"])[0].toLowerCase();
      book.made = { src: `Texts/${name}${ext}`, srcName: kept.srcName };
      files.push({ name: book.made.src, blob: kept.src, title: m.title });
      if (kept.map) {
        book.made.map = `texts/${m.id}.json`;
        const blob = new Blob([mapToJson(kept.map)], { type: "application/json" });
        files.push({ name: book.made.map, blob, title: m.title });
      }
    }
    books.push(book);
    const its = await store.getMarks(m.id);
    if (its.size) marks[m.id] = [...its];
  }
  const settings: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)!;
    if (k.startsWith("folio.") && !NOT_KEPT.test(k)) settings[k] = localStorage.getItem(k)!;
  }
  const made = new Date();
  const lib: Library = {
    folio: VERSION,
    made: made.toISOString(),
    books,
    marks,
    shelves: loadShelves(),
    settings,
  };
  const json = new Blob([JSON.stringify(lib)], { type: "application/json" });
  const out = await zip([{ name: "library.json", blob: json }, ...files], (i) =>
    step(i, files.length + 1, i ? files[i - 1].title : ""),
  );
  const day = [made.getFullYear(), made.getMonth() + 1, made.getDate()]
    .map((x) => String(x).padStart(2, "0"))
    .join("-");
  return new File([out], `Folio ${day}.zip`, { type: "application/zip" });
}

/** Is this file a backup? → what is in it, or null. */
export async function openBackup(file: Blob): Promise<Backup | null> {
  try {
    const parts = await unzip(file);
    const json = parts.get("library.json");
    if (!json) return null;
    const lib = JSON.parse(await json.text());
    return lib && lib.folio && Array.isArray(lib.books) ? { parts, lib } : null;
  } catch {
    return null;
  }
}

/** What bringing a backup back would do. */
export type Plan = {
  /** For each book: what tells its files from others */
  prints: (string | null | undefined)[][];
  /** How many books would be added to the shelf, for everyone */
  adds: number;
  /** … of these, how many someone else had added */
  others: number;
  /** How many are on the shelf already */
  here: number;
};

const byPrint = (metas: BookMeta[]) =>
  new Map(metas.flatMap((m): [string, BookMeta][] => (m.fingerprint ? [[m.fingerprint, m]] : [])));

/** Look before anything is sent. (The fingerprint in a backup is of another kind, or anyone's word: the files are asked.) */
export async function planRestore(
  { parts, lib }: Backup,
  metas: BookMeta[],
  step: Step = () => {},
): Promise<Plan> {
  const plan: Plan = { prints: [], adds: 0, others: 0, here: 0 };
  const here = byPrint(metas);
  const seen = new Set<string>();
  for (const [i, { file, made, title, by }] of lib.books.entries()) {
    step(i, lib.books.length, title);
    const pdf = parts.get(file);
    const text = made && parts.get(made.src);
    const prints = pdf ? await Promise.all([text, pdf].map((x) => x && fingerprintOf(x))) : [];
    plan.prints.push(prints);
    if (!pdf || prints.some((p) => p && seen.has(p))) continue;
    for (const p of prints) if (p) seen.add(p);
    if (prints.some((p) => p && here.has(p))) plan.here++;
    else {
      plan.adds++;
      if (by && by !== store.me()) plan.others++;
    }
  }
  return plan;
}

type Restored = {
  added: BookMeta[];
  joined: number;
  /** Books that were not added, because you said so */
  left: number;
  /** Titles of books whose PDF is missing from the file */
  lost: string[];
  /** What else did not come back, and why */
  problems: string[];
  /** The settings were taken over */
  settings: boolean;
  /** Books here that got notes */
  marked: string[];
};

/**
 * Bring a backup back. A book is known by its file: one that is on the shelf already keeps what it has, and gets what is
 * only in the backup: your marks on pages without any, your bookmarks and their names; your place is the one you read at
 * last. The others are added, unless `add` is false. `fresh`: you have nothing of your own in this browser yet, so the
 * settings come along.
 * `metas` are changed in place.
 */
export async function restoreBackup(
  { parts, lib }: Backup,
  metas: BookMeta[],
  { prints: all }: Plan,
  { add, fresh }: { add: boolean; fresh: boolean },
  step: Step = () => {},
): Promise<Restored> {
  const res: Restored = {
    added: [],
    joined: 0,
    left: 0,
    lost: [],
    problems: [],
    settings: false,
    marked: [],
  };
  const shelves = loadShelves();
  const shelfOf = new Map<string, Shelf>(); // the backup's shelf → the one here
  const shelfFor = (id: string | null | undefined, name: string | null | undefined) => {
    if (!id) return null;
    if (!shelfOf.has(id)) {
      let s = shelves.find((x) => x.id === id) || shelves.find((x) => name && x.name === name);
      if (!s) shelves.push((s = { id, name: name || "Shelf" }));
      shelfOf.set(id, s);
    }
    return shelfOf.get(id)!;
  };
  if (fresh) for (const s of lib.shelves || []) if (s && s.id) shelfFor(s.id, s.name);
  const here = byPrint(metas);
  let i = 0;
  for (const { file, made, by: _, ...kept } of lib.books) {
    const at = i++;
    step(at, lib.books.length, kept.title);
    const pdf = parts.get(file);
    if (!pdf) {
      res.lost.push(kept.title);
      continue;
    }
    const prints = all[at];
    let mine = prints.map((p) => p && here.get(p)).find((m) => !!m);
    if (!mine && !add) {
      res.left++;
      continue;
    }
    const s = shelfFor(kept.shelf, kept.shelfName);
    const was: BookMeta = {
      ...kept,
      shelf: s ? s.id : null,
      shelfName: s ? s.name : null,
      look: safeLook(kept.look) ?? chooseLook(String(kept.id), String(kept.title)),
      outline: outlineFor(kept.outline),
      bookmarks: Array.isArray(kept.bookmarks) ? kept.bookmarks.filter(Number.isInteger) : [],
      pageTone: isColour(kept.pageTone) ? kept.pageTone : null,
    };
    const marks = marksFromBackup(lib.marks?.[was.id], was.pages);
    const text = made && parts.get(made.src);
    const map = await mapIn(parts, made);
    try {
      if (!mine) {
        // (copies: slices of the chosen file would be gone with it)
        const copy = async (x: Blob, type = "") => new Blob([await x.arrayBuffer()], { type });
        const cover = parts.get(`covers/${was.id}.jpg`);
        const sent = await store.addBook(
          { ...was },
          await copy(pdf, "application/pdf"),
          cover && (await copy(cover, "image/jpeg")),
          made && text ? { src: await copy(text), srcName: made.srcName, map } : null,
          (x) => step(at + x / 2, lib.books.length, was.title),
        );
        for (const p of prints) if (p) here.set(p, sent.meta);
        if (sent.known) mine = sent.meta;
        else {
          res.added.push(sent.meta);
          await sendNotes(sent.meta, was, marks, res);
          continue;
        }
      }
      await join(mine, was, marks, { pdf, map }, res);
      res.joined++;
    } catch (err) {
      // (without the server, or without you, the others would fail too. What did come back does no harm the next time.)
      if ([0, 401, 403].includes((err as { status?: number }).status ?? -1)) {
        saveShelves(shelves);
        throw err;
      }
      console.error("restore", was.title, err);
      res.problems.push(`${shorten(was.title)}: ${(err as Error).message.replace(/\.$/, "")}`);
    }
  }
  if (fresh && (res.added.length + res.joined || !add)) {
    for (const [k, v] of Object.entries(lib.settings || {}))
      if (k.startsWith("folio.") && !NOT_KEPT.test(k)) localStorage.setItem(k, v);
    res.settings = true;
  }
  saveShelves(shelves);
  return res;
}

/** Where each line of a text went, if the backup knows it and it makes sense. */
async function mapIn(parts: Map<string, Blob>, made: MadePaths | undefined) {
  const map = made?.map ? parts.get(made.map) : null;
  return map ? mapFrom(await map.text()) : null;
}

/** Your marks and bookmarks of `was`, a book whose pages are those of `mine`. */
async function sendNotes(mine: BookMeta, was: BookMeta, marks: Marks, res: Restored) {
  const pages = [...marks].map(([page, strokes]) => ({ page, strokes }));
  const bookmarks = bookmarksOf(was);
  if (!pages.length && !bookmarks.length) return;
  await store.addNotes(mine, pages, bookmarks);
  res.marked.push(mine.id);
  const full = pages.filter(tooFull).length;
  if (full)
    res.problems.push(
      `${shorten(mine.title)}: ${full} ${full === 1 ? "page has" : "pages have"} too many marks`,
    );
}

async function join(
  mine: BookMeta,
  was: BookMeta,
  marks: Marks,
  theirs: { pdf: Blob; map: PlaceMap | null },
  res: Restored,
) {
  const alike = !mine.text || !was.text || setAlike(mine, was);
  if (!alike) {
    // the same text, set in another way: its places and marks are where the words are here
    const own = await store.getMade(mine.id);
    if (!own?.map || !theirs.map) {
      // (on these pages they would stand beside other words)
      if (marks.size || was.bookmarks?.length)
        res.problems.push(
          `${shorten(mine.title)}: it is set in another way here, so its notes don’t fit`,
        );
      return;
    }
    const doc = await openPdf(await own.blob.arrayBuffer());
    try {
      const gone = await carry(
        { meta: was, marks, blob: theirs.pdf, map: theirs.map },
        { doc, map: own.map, rtl: !!mine.rtl, pages: mine.pages },
      );
      marks = gone.marks || new Map();
      was = {
        ...was,
        from: mine.from,
        pages: mine.pages,
        spread: gone.spread ?? mine.spread,
        bookmarks: gone.bookmarks,
        flagNames: gone.flagNames,
      };
    } finally {
      doc.destroy();
    }
  } else relay(was, fromOf(mine)); // (its places counted as they are here)

  if (!mine.openedAt && !mine.shelf) {
    // (you have done nothing with it in this browser: it stands and looks as it did)
    const { shelf, shelfName, section, order, paper, look } = was;
    Object.assign(mine, { shelf, shelfName, section, look: { ...mine.look, ...look } });
    if (order != null) mine.order = order;
    if (paper) mine.paper = paper;
    if (alike && was.turns) Object.assign(mine, { turns: was.turns, handled: was.handled });
  }
  if (alike && !mine.own && was.own) mine.own = was.own;
  if ((was.openedAt || 0) > (mine.openedAt || 0)) {
    mine.spread = was.spread;
    mine.openedAt = was.openedAt;
  }
  await store.putBook(mine);
  await sendNotes(mine, was, marks, res);
}
