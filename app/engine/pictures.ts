// The interface's pictures: choices shown as the things themselves. The tools standing in the tray (rendered in Blender
// and inked here), lights, papers and boards (photographs of this app), and a book's
// own cover and spine, stamped by the same dies as the real ones (stamping.ts).

import type { DataTexture } from "three";

import { bindingKind } from "./binding.ts";
import { bookDims } from "./book3d.ts";
import type { LightId } from "./lights.ts";
import type { App } from "./main.ts";
import { coverArt, spineArt } from "./stamping.ts";
import * as store from "./store.ts";
import type { BookMeta, Look } from "./types.ts";

const picture = (name: string) => `/media/ui/${name}.webp`;

/** One picture of a strip of `n`, as the properties of a style. */
// (over: a little larger than its place, so that nothing of its neighbours shows at the edge)
export const tileOf = (name: string, k: number, n: number, over = 0) => {
  const z = 1 + 2 * over;
  const at = n > 1 ? (((k * z + over) / (n * z - 1)) * 100).toFixed(3) : 50;
  return {
    backgroundImage: `url(${picture(name)})`,
    backgroundSize: `${+(n * z * 100).toFixed(2)}% ${+(z * 100).toFixed(2)}%`,
    backgroundPosition: `${at}% ${over ? 50 : 0}%`,
  };
};
export const LIGHT_TILES: LightId[] = ["candle", "oil", "desk", "fire", "sun", "rain"];
export const BOARD_TILES = ["none", "painted", "oak", "glass"];
export const FACE_TILES = [
  "garamond",
  "source",
  "basker",
  "termes",
  "modern",
  "noto",
  "inter",
  "jost",
  "courier",
];
export const SKIN_TILES = ["papyrus", "parchment", "bamboo", "letter", "indigo"];

function load(name: string) {
  return new Promise<HTMLImageElement>((ok, no) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = no;
    im.src = picture(name);
  });
}

// ------------------------------------------------------------------ the tools
// Each stands in the picture twice: above as it is with its coloured parts black, below how much light those parts give
// back in white. What colour they have is worked out between the two, in light, not in screen values.
const TOOLS = ["pen", "pencil", "marker", "eraser"];
const LIN = Float32Array.from({ length: 256 }, (_, i) =>
  i / 255 <= 0.04045 ? i / 255 / 12.92 : Math.pow((i / 255 + 0.055) / 1.055, 2.4),
);
const enc = (v: number) =>
  255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(Math.min(1, v), 1 / 2.4) - 0.055);
let sheet: Promise<{ px: Uint8ClampedArray; W: number; w: number; h: number }> | null = null;

function toolSheet() {
  sheet ??= load("tray").then((im) => {
    const c = document.createElement("canvas");
    c.width = im.width;
    c.height = im.height;
    const x = c.getContext("2d", { willReadFrequently: true })!;
    x.drawImage(im, 0, 0);
    return {
      px: x.getImageData(0, 0, c.width, c.height).data,
      W: c.width,
      w: c.width / TOOLS.length,
      h: c.height / 2,
    };
  });
  return sheet;
}

/** A key of a typewriter on its lever, its letter in the ink's colour. (It is no part of the rendered sheet.) */
function drawKey(canvas: HTMLCanvasElement, W: number, H: number, rgb: number[]) {
  canvas.width = W;
  canvas.height = H;
  const x = canvas.getContext("2d")!;
  const [cx, cy, r] = [W / 2, 0.37 * W, 0.33 * W];
  const across = (from: number, to: number, ...stops: string[]) => {
    const g = x.createLinearGradient(from, 0, to, 0);
    stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
    return g;
  };
  const disc = (radius: number, fill: CanvasGradient | string) => {
    x.fillStyle = fill;
    x.beginPath();
    x.arc(cx, cy, radius, 0, 2 * Math.PI);
    x.fill();
  };
  x.fillStyle = across(cx - 0.07 * W, cx + 0.07 * W, "#55534f", "#c9c6bf", "#6d6a65", "#3b3937");
  x.fillRect(cx - 0.07 * W, cy, 0.14 * W, H);
  disc(r, across(cx - r, cx + r, "#8d8a84", "#f3f1ec", "#a9a69f", "#5e5b56"));
  disc(0.84 * r, "#4a4844");
  const face = x.createRadialGradient(cx - 0.3 * r, cy - 0.4 * r, 0, cx, cy, 0.9 * r);
  face.addColorStop(0, "#fffdf6");
  face.addColorStop(1, "#e4dfd2");
  disc(0.78 * r, face);
  x.fillStyle = `rgb(${rgb.join(",")})`;
  x.font = `600 ${1.05 * r}px "Folio Serif", Georgia, serif`;
  x.textAlign = "center";
  x.textBaseline = "alphabetic";
  x.fillText("T", cx, cy + 0.36 * r);
}

/** The Underliner: a white fineliner with a felt tip, and a collar in its colour. */
function drawLiner(canvas: HTMLCanvasElement, W: number, H: number, rgb: number[]) {
  canvas.width = W;
  canvas.height = H;
  const x = canvas.getContext("2d")!;
  const cx = W / 2;
  /** A piece as wide at its two ends as this, lit from the left. */
  const piece = (y0: number, r0: number, y1: number, r1: number, shades: string[]) => {
    const r = Math.max(r0, r1) * W;
    const g = x.createLinearGradient(cx - r, 0, cx + r, 0);
    shades.forEach((c, i) => g.addColorStop(i / (shades.length - 1), c));
    x.fillStyle = g;
    x.beginPath();
    x.moveTo(cx - r0 * W, y0 * W);
    x.lineTo(cx + r0 * W, y0 * W);
    x.lineTo(cx + r1 * W, y1 * W);
    x.lineTo(cx - r1 * W, y1 * W);
    x.fill();
  };
  const shade = (by: number) => `rgb(${rgb.map((v) => Math.round(v * by)).join(",")})`;
  const ink = [shade(0.8), shade(1), shade(0.9), shade(0.62)];
  piece(0.04, 0.028, 0.17, 0.034, ink);
  piece(0.17, 0.05, 0.34, 0.06, ["#77746e", "#e9e7e1", "#a19e97", "#5b5852"]);
  piece(0.34, 0.085, 0.62, 0.17, ["#c9c6bf", "#fdfcf9", "#e6e3dc", "#a5a29b"]);
  piece(0.62, 0.18, 0.76, 0.18, ink);
  piece(0.76, 0.18, H / W, 0.18, ["#c9c6bf", "#fdfcf9", "#e6e3dc", "#a5a29b"]);
}

/** Draw a tool ('pen', 'pencil', 'marker', 'under', 'type', 'eraser') into a canvas, in an ink's colour [r, g, b]. */
export async function drawTool(canvas: HTMLCanvasElement, kind: string, rgb: number[] = [0, 0, 0]) {
  const key = kind + String(rgb);
  if (canvas.dataset.key === key) return;
  canvas.dataset.key = key;
  const S = await toolSheet().catch(() => null);
  if (!S || canvas.dataset.key !== key) return;
  if (kind === "type") return drawKey(canvas, S.w, S.h, rgb);
  if (kind === "under") return drawLiner(canvas, S.w, S.h, rgb);
  canvas.width = S.w;
  canvas.height = S.h;
  const x = canvas.getContext("2d")!;
  const out = x.createImageData(S.w, S.h);
  const ink = rgb.map((v) => LIN[v]);
  const x0 = TOOLS.indexOf(kind) * S.w;
  for (let r = 0; r < S.h; r++)
    for (let c = 0; c < S.w; c++) {
      const i = 4 * (r * S.W + x0 + c);
      const add = LIN[S.px[i + 4 * S.h * S.W]];
      const o = 4 * (r * S.w + c);
      for (let k = 0; k < 3; k++) out.data[o + k] = enc(LIN[S.px[i + k]] + add * ink[k]);
      out.data[o + 3] = S.px[i + 3];
    }
  x.putImageData(out, 0, 0);
}

// ------------------------------------------------------------------ a book's cover and spine
let grain: Promise<HTMLImageElement | null> | null = null;

/** What stamping.ts made (rows from the bottom up), on its cloth, `h` CSS pixels high. */
async function bound(tex: DataTexture, look: Look, h: number, cmW: number, cmH: number) {
  const { width, height } = tex.image;
  const data = tex.image.data!; // (stamping.ts always gives it some)
  const art = document.createElement("canvas");
  art.width = width;
  art.height = height;
  const row = new ImageData(
    new Uint8ClampedArray(data.buffer, data.byteOffset, data.length).slice(),
    width,
    height,
  );
  for (let i = 3; i < row.data.length; i += 4) row.data[i] = 255;
  art.getContext("2d")!.putImageData(row, 0, 0);
  tex.dispose();
  const c = blank(h, cmW / cmH);
  const x = c.getContext("2d")!;
  x.save();
  x.scale(1, -1);
  x.imageSmoothingQuality = "high";
  x.drawImage(art, 0, -c.height, c.width, c.height);
  x.restore();
  grain ??= load("bindings").catch(() => null);
  const g = await grain;
  if (g) {
    x.globalCompositeOperation = "multiply";
    const s = g.height;
    const k = bindingKind(look) === "leather" ? 1 : 0;
    const t = Math.round(s * 0.9);
    for (let yy = 0; yy < c.height; yy += t)
      for (let xx = 0; xx < c.width; xx += t) x.drawImage(g, k * s, 0, s, s, xx, yy, t, t);
  }
  return c;
}

function blank(h: number, aspect: number) {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const c = document.createElement("canvas");
  c.height = Math.round(h * dpr);
  c.width = Math.max(1, Math.round(h * aspect * dpr));
  c.style.height = `${h}px`;
  c.style.width = `${(h * aspect).toFixed(1)}px`;
  return c;
}

const dimsOf = (app: App, meta: BookMeta) =>
  bookDims(meta.pages, meta.aspect, app.paperFor(meta).calRel);

/** A book's front cover as `look` binds it. */
export async function coverPic(app: App, meta: BookMeta, look: Look, h: number) {
  const d = dimsOf(app, meta);
  if (look.coverMode === "image") {
    const blob = await store.getCover(meta.id).catch(() => null);
    const im = blob && (await createImageBitmap(blob).catch(() => null));
    if (im) {
      const c = blank(h, d.Wc / d.Hc);
      const s = Math.max(c.width / im.width, c.height / im.height);
      const x = c.getContext("2d")!;
      x.imageSmoothingQuality = "high";
      x.drawImage(
        im,
        (c.width - im.width * s) / 2,
        (c.height - im.height * s) / 2,
        im.width * s,
        im.height * s,
      );
      im.close();
      return c;
    }
  }
  return bound(coverArt(meta, look, d.Wc, d.Hc, 1, 26), look, h, d.Wc, d.Hc);
}

/** Its spine. */
export async function spinePic(app: App, meta: BookMeta, look: Look, h: number) {
  const d = dimsOf(app, meta);
  return bound(spineArt(meta, look, d.arc, d.Hc, d.T + 0.35, 1, 26), look, h, d.arc, d.Hc);
}

/** How thick and how tall a book is, in the pixels of a list's row. */
export function spineSize(app: App, meta: BookMeta) {
  const d = dimsOf(app, meta);
  return {
    w: Math.max(4, Math.min(22, d.T * 4.2)).toFixed(1),
    h: Math.max(20, Math.min(44, d.Hc * 1.72)).toFixed(1),
  };
}
