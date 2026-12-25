// What a text looks like in a style, before it is set for good: its own first page, small (the upload dialog shows them).

import type { Sample } from "./events.ts";
import { PAPER_TYPES } from "./paper.ts";
import { openPdf, renderPageToCanvas } from "./pdfdoc.ts";
import { typeset } from "./textbook.ts";
import type { TextChoice } from "./types.ts";
import { SKIN_TILES, tileOf } from "./ui-pictures.ts";

const WIDE = 112; // px

export async function sampleOf(id: number, file: File, choice: TextChoice): Promise<Sample> {
  const text = async () => ({ name: file.name, bytes: await file.arrayBuffer() });
  const made = await typeset({ key: `chosen-${id}`, file: text, choice, only: 1 });
  const doc = await openPdf(made.pdf);
  try {
    const n = made.rtl ? doc.numPages : 1;
    const page = (await doc.getPage(n)).getViewport({ scale: 1 });
    const w = Math.round(WIDE * Math.min(3, window.devicePixelRatio || 1));
    const canvas = await renderPageToCanvas(doc, n, w, Math.round((w * page.height) / page.width));
    const sheet = made.sheet?.type ?? "";
    // (gold is laid on its blue, not printed into it)
    if (sheet === "indigo") canvas.style.mixBlendMode = "screen";
    const skin = SKIN_TILES.indexOf(sheet);
    return {
      canvas,
      under:
        skin >= 0
          ? tileOf("skins", skin, SKIN_TILES.length, 0.015)
          : { background: (PAPER_TYPES[sheet] ?? PAPER_TYPES.wove).tint },
      shape: (page.width / page.height).toFixed(4),
      style: made.style,
      about: made.about,
    };
  } finally {
    doc.destroy();
  }
}
