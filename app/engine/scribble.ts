// Drawings of ink outside a page: a look at what was written on one, and a line of a tool on a scrap of paper.

import { clamp } from "./anim.ts";
import {
  type Drawer,
  drawStroke,
  inkSettings,
  makeStroke,
  pointFactors,
  TOOL_KIND,
} from "./ink.ts";
import type { NewStroke, Tool } from "./ink.ts";
import { drawTyped } from "./note-drawing.ts";
import type { Note } from "./textmarks.ts";

/** What was written, cut out of its page, on its own. */
export function scrapOf(note: Note, aspect: number) {
  const cv = document.createElement("canvas");
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const pad = 0.012;
  const x0 = Math.max(0, note.x0 - pad);
  const y0 = Math.max(0, note.y0 - pad * aspect);
  const w = Math.min(1, note.x1 + pad) - x0;
  const h = Math.min(1, note.y1 + pad * aspect) - y0;
  // (as large as on the page, but no larger than the row)
  const page = Math.min(560, 284 / w, 110 / (h / aspect));
  const W = page * dpr;
  cv.width = Math.max(1, Math.round(w * W));
  cv.height = Math.max(1, Math.round((h * W) / aspect));
  cv.style.width = `${cv.width / dpr}px`;
  cv.style.height = `${cv.height / dpr}px`;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#eeedea";
  c.fillRect(0, 0, cv.width, cv.height);
  c.globalCompositeOperation = "multiply";
  c.translate(-x0 * W, (-y0 * W) / aspect);
  for (const s of note.strokes) drawStroke(c, s, W, W / aspect);
  return cv;
}

/** A line of a tool on a scrap of paper, about as large as it will be on the page (which is `share` of the screen wide). */
export function scribble(cv: HTMLCanvasElement, tool: Tool, share: number, print = false) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = (cv.width = Math.round((cv.clientWidth || 300) * dpr));
  const H = (cv.height = Math.round((cv.clientHeight || 40) * dpr));
  const x = cv.getContext("2d")!;
  x.fillStyle = "#eeedea";
  x.fillRect(0, 0, W, H);
  const kind = TOOL_KIND[tool] || "eraser";
  const page = Math.min(700, window.innerWidth * share) * dpr;
  const lh = 0.0118 * page * 1.62;
  if (print) {
    // a few lines of words, to see the ink over print
    x.font = `${(0.0225 * page).toFixed(1)}px "Folio Serif", Georgia, serif`;
    x.fillStyle = "rgba(38,34,30,0.82)";
    x.textBaseline = "middle";
    const LINES = [
      "μῆνιν ἄειδε θεὰ Πηληϊάδεω Ἀχιλῆος",
      "οὐλομένην, ἣ μυρί’ Ἀχαιοῖς ἄλγε’ ἔθηκε,",
      "πολλὰς δ’ ἰφθίμους ψυχὰς Ἄϊδι προΐαψεν",
    ];
    const from = kind === "type" ? 0.4 : 0.045; // (typed words need a margin)
    LINES.forEach((t, i) => x.fillText(t, W * from, H / 2 + (i - 1) * lh * 1.7));
  }
  if (kind === "type") {
    const [c, w] = [inkSettings.typeColor().rgb, (15 * dpr) / W];
    const note = { tool: "type", c, w } as const;
    drawTyped(x, { ...note, t: "See p. 12", pts: [0.05, 0.36, 0.48, 0.7] }, W, H);
    return;
  }
  if (kind === "under") {
    x.fillStyle = `rgb(${inkSettings.underColor().rgb.join(",")})`;
    x.fillRect(W * 0.045, H / 2 + 0.42 * lh, W * 0.62, Math.max(2 * dpr, 0.17 * lh));
    return;
  }
  if (kind === "eraser") {
    x.strokeStyle = "rgba(25,23,21,0.7)";
    x.fillStyle = "rgba(255,255,255,0.72)";
    x.lineWidth = 1.5 * dpr;
    x.beginPath();
    x.arc(
      W / 2,
      H / 2,
      Math.min(H * 0.46, 0.018 * inkSettings.get("eraser").size * page),
      0,
      Math.PI * 2,
    );
    x.fill();
    x.stroke();
    return;
  }
  const s: NewStroke = makeStroke(tool as Drawer); // (the eraser and the typewriter are done with above)
  const sens = inkSettings.get(tool).pressure!;
  const turns = print ? 3.2 : 5;
  for (let i = 0; i <= 110; i++) {
    const t = i / 110;
    const px = W * (0.07 + 0.86 * t);
    const py =
      kind === "marker"
        ? H / 2 + Math.sin(t * 7) * lh * 0.05
        : H * (0.5 + 0.25 * Math.sin(t * Math.PI * turns));
    // as a Pencil writes: light in, firm through the middle, lifting off
    const f = pointFactors(tool, 0.06 + 0.5 * Math.sin(Math.PI * clamp(t * 1.15, 0, 1)), sens);
    s.pts.push(px / page, py / page);
    s.wf.push(f.wf);
    if (s.gf) s.gf.push(f.gf!);
  }
  x.save();
  if (kind !== "pen") x.globalCompositeOperation = "multiply";
  drawStroke(x, s, page, page);
  x.restore();
}

/** A lead of the pencil, as it writes. */
export function scribbleLead(cv: HTMLCanvasElement, grade: string) {
  const { pencil } = inkSettings.v;
  const was = pencil.grade;
  pencil.grade = grade;
  scribble(cv, "pencil", 0.5);
  pencil.grade = was;
}
