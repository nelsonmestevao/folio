// Import PDFs into the library (texts and EPUBs too, made into books first: textbook.ts) and export them back out with
// annotations flattened in.

import type { PDFPage } from "pdf-lib";

import { fingerprintOf, tooLarge, UploadError } from "../lib/upload.ts";
import { bookDims } from "./book3d.ts";
import { analyseCover, COVER_V, coverCut, judgeCover } from "./cover.ts";
import { isPdf, isText } from "./filekind.ts";
import { loadTypewriter } from "./fonts.ts";
import { strokeLook, strokePolygons } from "./ink.ts";
import { fromFor, fromOf, startOf } from "./leaves.ts";
import { pictureOf } from "./note-drawing.ts";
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
import { coverOf, saidOf, typeset } from "./textbook.ts";
import { chooseLook } from "./textures.ts";
import { isLine, isTyped, lineColour, underlines } from "./typed.ts";
import type { BookMeta, MadeFrom, TextChoice } from "./types.ts";

function newId() {
  return "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

/** The shelf and the section that a new book goes to in this browser, and its place in an order of your own. */
export type Placed = {
  shelf: string | null;
  shelfName: string | null;
  section: string | null;
  order: number | null;
};

/**
 * A file becomes a book here, and goes to the server. known: the same file is on the shelf already, as this book.
 *   choice    how a text is set
 *   existing  the books that are known here: one of them is not made and sent again
 *   step      how much of it is done, 0 … 1
 * Throws an UploadError when it does not get to the server, and something else when the file can't be read.
 */
export async function importFile(
  file: File,
  existing: BookMeta[],
  choice: TextChoice,
  { shelf, shelfName, section, order }: Placed,
  step: (share: number) => void,
): Promise<{ meta: BookMeta; known: boolean }> {
  const text = isText(file);
  const problem = tooLarge(text ? { pdf: new Blob(), source: file } : { pdf: file });
  if (problem) throw new UploadError(problem, 413);
  const buf = await file.arrayBuffer();
  const fingerprint = (await fingerprintOf(buf)) ?? undefined;
  const here = fingerprint && existing.find((m) => m.fingerprint === fingerprint);
  if (here) return { meta: here, known: true };
  const placed = {
    addedAt: Date.now(),
    shelf,
    shelfName,
    section: (shelf && section) || null,
    ...(order != null ? { order } : {}),
  };
  // (half of the way it is made, the other half it is sent)
  const sending = (x: number) => step(0.5 + x / 2);
  if (text) {
    const { meta, pdf, cover, made } = await makeBook(file, buf, fingerprint, choice, (x) =>
      step(x / 2),
    );
    return store.addBook(Object.assign(meta, placed), pdf, cover, made, sending);
  }
  const doc = await openPdf(buf);
  try {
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
      openedAt: 0,
      spread: 0,
      bookmarks: [],
      outline: outline.slice(0, 400),
      fingerprint,
      look,
      coverV: COVER_V,
      ...placed,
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
    const pdf = new Blob([buf], { type: "application/pdf" });
    return await store.addBook(meta, pdf, coverBlob, null, sending);
  } finally {
    doc.destroy();
  }
}

/** A text or an EPUB becomes a book: → { meta, pdf, cover (Blobs), made (what it is kept with) }. */
async function makeBook(
  file: File,
  buf: ArrayBuffer,
  fingerprint: string | undefined,
  choice: TextChoice,
  step: (share: number) => void,
): Promise<{ meta: Omit<BookMeta, "addedAt">; pdf: Blob; cover: Blob | null; made: MadeFrom }> {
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

async function pngOf(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error("A typed note could not be drawn.");
  return blob.arrayBuffer();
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
  const { PDFDocument, PDFName, radians, ReadingDirection, rgb, BlendMode } =
    await import("pdf-lib");
  const blob = await store.getFile(meta.id);
  if (!blob) throw new Error("The PDF file is missing.");
  const bytes = await blob.arrayBuffer();
  const marks = await store.getMarks(meta.id);
  const d = bookDims(meta.pages, meta.aspect);
  const boxAspect = d.Wp / d.Hp;
  const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  // Underlines stay on the selected lines, even when the Post-it has moved.
  for (const [owner, strokes] of marks) {
    for (const s of strokes) {
      const colour = lineColour(s);
      if (!s.anchor || !colour) continue;
      for (const offset of new Set(s.anchor.map(([page]) => page))) {
        const n = owner + offset;
        if (n < 1 || n > pdf.getPageCount()) continue;
        const page = pdf.getPage(n - 1);
        for (const { x0, y0, x1, y1 } of underlines(s, offset)) {
          const a = boxToPdf(x0, y0, page, boxAspect);
          const b = boxToPdf(x1, y1, page, boxAspect);
          page.drawRectangle({
            x: Math.min(a.X, b.X),
            y: Math.min(a.Y, b.Y),
            width: Math.abs(a.X - b.X),
            height: Math.abs(a.Y - b.Y),
            color: rgb(colour[0] / 255, colour[1] / 255, colour[2] / 255),
          });
        }
      }
    }
  }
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
      if (isLine(s)) {
        count++; // (it is drawn already)
        continue;
      }
      if (isTyped(s)) {
        // as a picture: the PDF's own fonts lack most letters. A folded one lies open: nobody can open it there
        await loadTypewriter();
        const [x0, y0, x1, y1] = s.pts as [number, number, number, number];
        const at = boxToPdf(x0, y1, page, boxAspect);
        const picture = pictureOf(s, 5 * W, boxAspect);
        page.drawImage(await pdf.embedPng(await pngOf(picture)), {
          x: at.X,
          y: at.Y,
          width: Math.hypot(ex.X - o.X, ex.Y - o.Y) * (x1 - x0),
          height: Math.hypot(ey.X - o.X, ey.Y - o.Y) * (y1 - y0),
          rotate: radians(Math.atan2(ex.Y - o.Y, ex.X - o.X)),
        });
        count++;
        continue;
      }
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
