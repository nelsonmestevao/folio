import type { PDFDocumentProxy } from "pdfjs-dist";

import type { Dims } from "./book3d.ts";
// Small pictures of a book's pages, to find one by its looks (a scan often has no contents, but you know the page when you
// see it). Every page that is read leaves one behind; the others are made when they come into view, and all of them are
// kept (textstore.ts). Mixed into Reader (reader.js).
import { canvasToBlob, renderPageToCanvas, renderQueue } from "./pdfdoc.ts";
import { getThumbs, putThumb } from "./textstore.ts";
import type { BookMeta } from "./types.ts";

const HIGH = 300; // px

export class Thumbs {
  // what the reader has (reader.js); `declare`, for only these methods are joined to it
  declare visit: object;
  declare meta: BookMeta;
  declare doc: PDFDocumentProxy | null;
  declare d: Dims;
  // the pictures of the book that is open, and the visit they were read for
  declare thumbVisit: object | null;
  declare thumbs: Map<number, string> | null;
  declare thumbsKept: Promise<void>;

  /** What there is already: Map(page → address of its picture). */
  thumbsOf() {
    const { visit, meta } = this;
    if (this.thumbVisit !== visit) {
      this.dropThumbs();
      this.thumbVisit = visit;
      this.thumbs = new Map();
      // (the visit is the same: they have not been dropped)
      this.thumbsKept = getThumbs(meta.id).then((all) => {
        if (this.visit === visit)
          for (const [n, b] of all)
            if (!this.thumbs!.has(n)) this.thumbs!.set(n, URL.createObjectURL(b));
      });
    }
    return this.thumbsKept.then(() => this.thumbs);
  }

  dropThumbs() {
    for (const url of (this.thumbs || new Map()).values()) URL.revokeObjectURL(url);
    this.thumbs = this.thumbVisit = null;
  }

  /** A page has been drawn for reading: keep a small picture of it, if there's none. */
  async keepThumb(n: number, canvas: HTMLCanvasElement) {
    const { visit, meta } = this;
    if (this.thumbVisit === visit && this.thumbs!.has(n)) return;
    const small = document.createElement("canvas");
    small.height = HIGH;
    small.width = Math.round((HIGH * canvas.width) / canvas.height);
    const x = small.getContext("2d")!;
    x.imageSmoothingQuality = "high";
    x.drawImage(canvas, 0, 0, small.width, small.height); // (at once: the large one is let go of)
    const all = await this.thumbsOf();
    if (this.visit !== visit || all!.has(n)) return; // (in the same visit there is a list)
    const blob = await canvasToBlob(small, "image/jpeg", 0.8);
    if (!blob || this.visit !== visit || all!.has(n)) return;
    all!.set(n, URL.createObjectURL(blob));
    putThumb(meta.id, n, blob);
  }

  /** The address of page n's small picture, made now if need be; null when it isn't wanted any more. */
  async thumb(n: number): Promise<string | null | undefined> {
    const { visit, meta } = this;
    const all = await this.thumbsOf();
    // (closed meanwhile, there is no list any more: this throws then, and whoever asked gets no answer)
    if (all!.has(n)) return all!.get(n);
    if (this.visit !== visit || !this.doc) return null;
    try {
      const canvas = await renderQueue.push({
        key: `${meta.id}:${n}:thumb`,
        thumb: true,
        priority: 40,
        run: () => {
          if (this.visit !== visit || !this.doc) throw new Error("stale");
          return renderPageToCanvas(this.doc, n, Math.round((HIGH * this.d.Wp) / this.d.Hp), HIGH);
        },
      });
      await this.keepThumb(n, canvas);
      return all!.get(n) || null;
    } catch {
      return null;
    }
  }

  /** The list was scrolled on or closed: what isn't in view needn't be drawn. */
  forgetThumbs(keep: (n: number) => boolean = () => false) {
    renderQueue.cancelWhere((j) => j.thumb && !keep(+j.key.split(":")[1]));
  }
}
