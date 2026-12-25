// Import PDFs into the library (texts and EPUBs too, made into books first: textbook.ts) and export them back out with
// annotations flattened in.

import type { PDFPage } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";

import { signedOut } from "../lib/queries.ts";
import { fingerprintOf, tooLarge, UploadError } from "../lib/upload.ts";
import { bookDims } from "./book3d.ts";
import { analyseCover, COVER_V, coverCut, judgeCover } from "./cover.ts";
import { strokeLook, strokePolygons } from "./ink.ts";
import { fromFor, fromOf, startOf } from "./leaves.ts";
import {
  canvasToBlob,
  openPdf,
  readMeta,
  readOutline,
  renderPageToCanvas,
  samplePages,
  TONE_V,
} from "./pdfdoc.ts";
import * as store from "./store.ts";
import { coverOf, isText, newChoice, saidOf, typeset } from "./textbook.ts";
import { chooseLook } from "./textures.ts";
import type { BookMeta, MadeFrom } from "./types.ts";

function newId() {
  return "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

type ImportOptions = {
  shelf?: string | null;
  shelfName?: string | null;
  order?: number | null;
  sectionFor?: ((file: File) => string | null | undefined) | null;
  onAdded?: ((meta: BookMeta) => void) | null;
};

/**
 * Import files one at a time (keeps memory low on iPad): each becomes a book here, and goes to the server.
 *   shelf, shelfName  put the new books on one of your shelves
 *   sectionFor(file)  their section on it (a folder's subfolder), or null
 *   onAdded(meta)     after each book is on the server
 * @returns {Promise<{added: object[], skipped: string[], failed: string[], problems: string[], known: {meta, file}[]}>}
 *   failed: files that are no books; problems: why others did not get to the server
 *   known: files that were already in the library, with the book they are
 */
export async function importFiles(
  files: Iterable<File>,
  existing: BookMeta[],
  onProgress: ((i: number, n: number, name: string) => void) | null | undefined,
  {
    shelf = null,
    shelfName = null,
    order = null,
    sectionFor = null,
    onAdded = null,
  }: ImportOptions = {},
) {
  const added: BookMeta[] = [];
  const skipped: string[] = [];
  const failed: string[] = [];
  const problems: string[] = [];
  const already: { meta: BookMeta; file: File }[] = [];
  const byPrint = new Map(
    existing.flatMap((m): [string, BookMeta][] => (m.fingerprint ? [[m.fingerprint, m]] : [])),
  );
  const list = [...files];
  const has = (meta: BookMeta, file: File) => {
    skipped.push(file.name);
    already.push({ meta, file });
  };
  for (let i = 0; i < list.length; i++) {
    const file = list[i];
    const text = isText(file);
    if (!text && !isPdf(file)) {
      failed.push(file.name);
      continue;
    }
    onProgress && onProgress(i, list.length, file.name);
    // (half of the way it is made, the other half it is sent)
    const step = (x: number) => onProgress && onProgress(i + x - 0.5, list.length, file.name);
    const send = async (meta: BookMeta, pdf: Blob, cover: Blob | null, made?: MadeFrom) => {
      const sent = await store.addBook(meta, pdf, cover, made, (x) => step(0.5 + x / 2));
      if (meta.fingerprint) byPrint.set(meta.fingerprint, sent.meta);
      if (sent.known) return has(sent.meta, file); // (someone was faster)
      added.push(sent.meta);
      onAdded && onAdded(sent.meta);
    };
    let doc: PDFDocumentProxy | null = null;
    try {
      const problem = tooLarge(text ? { pdf: new Blob(), source: file } : { pdf: file });
      if (problem) throw new UploadError(problem, 413);
      const buf = await file.arrayBuffer();
      const fp = (await fingerprintOf(buf)) ?? undefined;
      const here = fp && byPrint.get(fp);
      if (here) {
        has(here, file);
        continue;
      }
      if (text) {
        const { meta: own, pdf, cover, made } = await makeBook(file, buf, fp, (x) => step(x / 2));
        const meta: BookMeta = Object.assign(own, {
          addedAt: Date.now() + i,
          shelf,
          shelfName,
          section: (shelf && sectionFor && sectionFor(file)) || null,
          ...(order != null ? { order: order + i } : {}),
        });
        await send(meta, pdf, cover, made);
        continue;
      }
      doc = await openPdf(buf);
      const m = await readMeta(doc, file.name);
      const outline = await readOutline(doc);
      const coverW = 1024;
      const cover = await renderPageToCanvas(doc, 1, coverW, Math.round(coverW / m.coverAspect));
      const analysis = await judgeCover(cover, doc);
      const coverBlob = await canvasToBlob(cover, "image/jpeg", 0.86);
      cover.width = cover.height = 1;
      const id = newId();
      const look = chooseLook(id, m.title, analysis);
      const meta: BookMeta = {
        id,
        title: m.title,
        author: m.author,
        pages: m.pages,
        aspect: m.aspect,
        pageW: m.pageW,
        pageH: m.pageH,
        size: file.size,
        fileName: file.name,
        addedAt: Date.now() + i,
        openedAt: 0,
        spread: 0,
        bookmarks: [],
        outline: outline.slice(0, 400),
        fingerprint: fp,
        look,
        coverV: COVER_V,
        shelf,
        shelfName,
        section: (shelf && sectionFor && sectionFor(file)) || null,
        ...(order != null ? { order: order + i } : {}),
      };
      if (analysis.text)
        meta.cut = 1; // (should you want it on the outside, it is still there to read)
      else if (look.coverMode === "image") meta.cut = await coverCut(doc).catch(() => undefined);
      if (fromFor(meta) > 1) meta.from = fromFor(meta);
      // (now, while the file is here: later it would have to be fetched)
      const measured = await samplePages(doc, fromOf(meta)).catch(() => null);
      if (measured) {
        const { tone, inner } = measured;
        Object.assign(meta, { inner, toneV: TONE_V, ...(tone ? { pageTone: tone } : {}) });
      }
      await send(meta, new Blob([buf], { type: "application/pdf" }), coverBlob);
    } catch (err) {
      if (signedOut(err)) throw err;
      console.error("import failed", file.name, err);
      if (err instanceof UploadError) problems.push(`${file.name}: ${err.message}`);
      else failed.push(file.name);
      if (err instanceof UploadError && err.status === 0) {
        // (the others would not get there either)
        const left = list.length - i - 1;
        if (left) problems.push(`${left} more ${left === 1 ? "was" : "were"} not sent`);
        break;
      }
    } finally {
      if (doc) doc.destroy();
    }
  }
  return { added, skipped, failed, problems, known: already };
}

const isPdf = (f: File) => /pdf/i.test(f.type) || /\.pdf$/i.test(f.name);

/** A text or an EPUB becomes a book: → { meta, pdf, cover (Blobs), made (what it is kept with) }. */
async function makeBook(
  file: File,
  buf: ArrayBuffer,
  fingerprint: string | undefined,
  step: (share: number) => void,
): Promise<{ meta: Omit<BookMeta, "addedAt">; pdf: Blob; cover: Blob | null; made: MadeFrom }> {
  const choice = newChoice();
  const src = new Blob([buf], {
    type: /\.epub$/i.test(file.name) ? "application/epub+zip" : "text/plain",
  });
  const made = await typeset(
    { key: fingerprint ?? newId(), file: { name: file.name, bytes: buf }, choice, cover: true },
    step,
  );
  const pdf = new Blob([made.pdf], { type: "application/pdf" });
  const doc = await openPdf(made.pdf);
  try {
    const m = await readMeta(doc, file.name);
    const id = newId();
    const title = made.about.title || m.title;
    // its own cover, or its title page for want of one (the board is stamped then)
    const own = await coverOf(made);
    const inner = made.rtl ? made.pages : Math.min(made.pages, made.front > 2 ? 3 : 1);
    const cover = own || (await renderPageToCanvas(doc, inner, 1024, Math.round(1024 / m.aspect)));
    const analysis = analyseCover(cover);
    const coverBlob = await canvasToBlob(cover, "image/jpeg", 0.88);
    cover.width = cover.height = 1;
    const meta: Omit<BookMeta, "addedAt"> = {
      id,
      title,
      author: made.about.author || "",
      pages: made.pages,
      aspect: m.aspect,
      pageW: m.pageW,
      pageH: m.pageH,
      size: pdf.size,
      fileName: file.name,
      openedAt: 0,
      spread: 0,
      bookmarks: [],
      outline: (await readOutline(doc)).slice(0, 400),
      fingerprint,
      look: chooseLook(id, title, { ...analysis, designed: !!own }),
      coverV: COVER_V,
      cut: 1, // (its cover is a picture of its own: every page is inside)
      // (nothing to measure on its pages: they are white, their margins wide enough)
      pageTone: "#ffffff",
      toneV: TONE_V,
      inner: 1,
      text: saidOf(made, choice),
      ...(made.rtl ? { rtl: true } : {}),
    };
    meta.spread = startOf(meta);
    return { meta, pdf, cover: coverBlob, made: { src, srcName: file.name, map: made.map } };
  } finally {
    doc.destroy();
  }
}

// ------------------------------------------------------------------ folders
const HIDDEN = (seg: string) => seg.startsWith(".") || seg === "__MACOSX";

/**
 * Sort a folder's files into shelves: the folder itself becomes a shelf (several dropped folders, several
 * shelves) and each subfolder a section on it ("Ancient / Greek" for a folder inside a folder). Hidden files
 * and macOS's "._" companions are left out. `pathOf(file)` gives "Folder/Sub/file.pdf".
 * @returns {{ name: string, files: File[], sectionOf: Map<File, string|null> }[]}
 */
export function folderShelves(
  files: Iterable<File>,
  pathOf = (f: File) => f.webkitRelativePath || f.name,
) {
  const out = new Map<
    string,
    { name: string; files: File[]; sectionOf: Map<File, string | null> }
  >();
  const list = [...files]
    .map((f) => ({ f, parts: pathOf(f).split("/").filter(Boolean) }))
    .filter(({ f, parts }) => (isPdf(f) || isText(f)) && !parts.some(HIDDEN))
    .sort((a, b) => collator.compare(a.parts.join("/"), b.parts.join("/")));
  for (const { f, parts } of list) {
    const name = parts.length > 1 ? parts[0] : "";
    if (!out.has(name)) out.set(name, { name, files: [], sectionOf: new Map() });
    const g = out.get(name)!;
    g.files.push(f);
    const sub = parts.slice(1, -1);
    g.sectionOf.set(f, sub.length ? sub.join(" / ") : null);
  }
  return [...out.values()];
}
const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

/** Every file under the folders dropped on the page (desktop browsers), as [File, "Folder/Sub/file.pdf"]. */
export async function filesFromDrop(items: Iterable<DataTransferItem>) {
  const entries = [...items]
    .map((it) => (it.webkitGetAsEntry ? it.webkitGetAsEntry() : null))
    .filter((e) => !!e);
  const out: [file: File, path: string][] = [];
  const readAll = (dir: FileSystemDirectoryEntry) =>
    new Promise<FileSystemEntry[]>((resolve) => {
      const reader = dir.createReader();
      const all: FileSystemEntry[] = [];
      const more = () =>
        reader.readEntries(
          (batch) => {
            if (!batch.length) return resolve(all);
            all.push(...batch);
            more();
          },
          () => resolve(all),
        );
      more();
    });
  const isFile = (e: FileSystemEntry): e is FileSystemFileEntry => e.isFile;
  const isFolder = (e: FileSystemEntry): e is FileSystemDirectoryEntry => e.isDirectory;
  const walk = async (entry: FileSystemEntry, path: string) => {
    if (isFile(entry)) {
      const file = await new Promise<File | null>((res) => entry.file(res, () => res(null)));
      if (file) out.push([file, path + entry.name]);
    } else if (isFolder(entry) && !HIDDEN(entry.name)) {
      for (const child of await readAll(entry)) await walk(child, `${path}${entry.name}/`);
    }
  };
  for (const e of entries) await walk(e, "");
  return { pairs: out, hasFolder: entries.some((e) => e.isDirectory) };
}

/** Map a point in the book's page box (u across, v down) to PDF user space for this page. */
function boxToPdf(u: number, v: number, page: PDFPage, boxAspect: number) {
  const crop = page.getCropBox();
  const rot = ((page.getRotation().angle % 360) + 360) % 360;
  // size of the page as displayed (rotation applied)
  const vw = rot % 180 === 0 ? crop.width : crop.height;
  const vh = rot % 180 === 0 ? crop.height : crop.width;
  // the page was fitted (letterboxed) into the box when rendered
  const pageAspect = vw / vh;
  let fw = 1;
  let fh = 1;
  if (pageAspect > boxAspect) fh = boxAspect / pageAspect;
  else fw = pageAspect / boxAspect;
  const pu = (u - (1 - fw) / 2) / fw;
  const pv = (v - (1 - fh) / 2) / fh;
  let X: number;
  let Y: number;
  switch (rot) {
    case 90:
      X = crop.x + pv * crop.width;
      Y = crop.y + pu * crop.height;
      break;
    case 180:
      X = crop.x + crop.width - pu * crop.width;
      Y = crop.y + pv * crop.height;
      break;
    case 270:
      X = crop.x + crop.width - pv * crop.width;
      Y = crop.y + crop.height - pu * crop.height;
      break;
    default:
      X = crop.x + pu * crop.width;
      Y = crop.y + crop.height - pv * crop.height;
  }
  return { X, Y, boxW: vw / fw };
}

export async function exportAnnotated(meta: BookMeta) {
  const { PDFDocument, PDFName, ReadingDirection, rgb, BlendMode } = await import("pdf-lib");
  const blob = await store.getFile(meta.id);
  if (!blob) throw new Error("The PDF file is missing.");
  const bytes = await blob.arrayBuffer();
  const marks = await store.getMarks(meta.id);
  const d = bookDims(meta.pages, meta.aspect);
  const boxAspect = d.Wp / d.Hp;
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  let count = 0;
  for (const [pageNum, strokes] of marks) {
    if (pageNum < 1 || pageNum > pdf.getPageCount()) continue;
    const page = pdf.getPage(pageNum - 1);
    // page box (u across, v down) → PDF user space is a similarity: fix it from three points
    const o = boxToPdf(0, 0, page, boxAspect);
    const ex = boxToPdf(1, 0, page, boxAspect);
    const ey = boxToPdf(0, 1, page, boxAspect);
    const W = o.boxW; // the stroke outlines are built in points, so their curves keep their detail
    const H = W / boxAspect;
    for (const s of strokes) {
      if (!s.pts || s.pts.length < 2) continue;
      const look = strokeLook(s);
      let path = "";
      for (const poly of strokePolygons(s, W, H)) {
        for (let i = 0; i < poly.length; i += 2) {
          const u = poly[i] / W;
          const v = poly[i + 1] / H;
          const X = o.X + (ex.X - o.X) * u + (ey.X - o.X) * v;
          const Y = o.Y + (ex.Y - o.Y) * u + (ey.Y - o.Y) * v;
          // drawSvgPath draws relative to (0,0) with y pointing down → negate Y
          path += `${i ? "L" : "M"}${X.toFixed(2)} ${(-Y).toFixed(2)}`;
        }
        path += "Z";
      }
      // one nonzero fill per stroke: like on screen, a stroke never darkens where it crosses itself
      page.drawSvgPath(path, {
        x: 0,
        y: 0,
        color: rgb(look.rgb[0] / 255, look.rgb[1] / 255, look.rgb[2] / 255),
        // a pencil's grain stays on screen; in the PDF it is an even grey of the same weight
        opacity: look.alpha * look.cover,
        blendMode: look.kind === "pen" ? BlendMode.Normal : BlendMode.Multiply,
      });
      count++;
    }
  }
  if (meta.rtl) {
    // (here its last page lies first, as in the hand; elsewhere it's read from page 1)
    const all = pdf.getPages();
    for (let i = all.length - 1; i >= 0; i--) pdf.removePage(i);
    for (const p of all.reverse()) pdf.addPage(p);
    pdf.catalog.delete(PDFName.of("PageLabels"));
    pdf.catalog.getOrCreateViewerPreferences().setReadingDirection(ReadingDirection.R2L);
  }
  const out = await pdf.save();
  const base = (meta.fileName || meta.title || "book").replace(
    /\.(?:pdf|epub|txt|text|md|markdown)$/i,
    "",
  );
  return {
    blob: new Blob([out as Uint8Array<ArrayBuffer>], { type: "application/pdf" }),
    name: count || !meta.text ? `${base} (annotated).pdf` : `${base}.pdf`,
    count,
  };
}
