import { afterEach, expect, test } from "bun:test";

import { loadFonts, retryFailedFonts } from "./fonts.ts";

const SHEET = "http://folio.test/assets/css/app.css";
const FONT_FACE_RULE = 5;
const real = { document: globalThis.document, CSSRule: globalThis.CSSRule };
const realFace = globalThis.FontFace;

type Face = { family: string; weight: string; style: string; status: string };
/** What a new FontFace was made with. */
type Made = { family: string; src: string; weight?: string; style?: string };

/** An @font-face rule as Chromium has it: what the rule doesn't say is empty. */
const rule = (says: Record<string, string>) => ({
  type: FONT_FACE_RULE,
  parentStyleSheet: { href: SHEET },
  style: { getPropertyValue: (name: string) => says[name] || "" },
});

/** A page with these faces and rules. → the faces that are made and loaded from then on. */
function page(faces: Face[], rules: object[]) {
  const made: Made[] = [];
  class FakeFace {
    made: Made;
    constructor(family: string, src: string, more: Omit<Made, "family" | "src">) {
      this.made = { family, src, weight: more.weight, style: more.style };
    }
    async load() {
      made.push(this.made);
    }
  }
  Object.assign(globalThis, {
    document: { fonts: new Set<object>(faces), styleSheets: [{ href: SHEET, cssRules: rules }] },
    CSSRule: { FONT_FACE_RULE },
    FontFace: FakeFace,
  });
  return made;
}

afterEach(() => {
  Object.assign(globalThis, real, { FontFace: realFace });
});

const serif = rule({
  "font-family": '"Folio Serif"',
  src: 'url("/fonts/folio-serif.woff2") format("woff2")',
});
const italic = rule({
  "font-family": '"Folio Serif"',
  "font-style": "italic",
  src: 'url("/fonts/folio-serif-italic.woff2") format("woff2")',
});
/** A face as Chromium has it: a rule that says no weight gives "normal". */
const face = (status: string, style = "normal", weight = "normal"): Face => ({
  family: "Folio Serif",
  weight,
  style,
  status,
});

test("a face that failed is loaded again, from its own rule", async () => {
  const made = page([face("error"), face("loaded", "italic")], [serif, italic]);
  await retryFailedFonts();
  expect(made).toEqual([
    {
      family: "Folio Serif",
      src: "url(http://folio.test/fonts/folio-serif.woff2)",
      weight: "normal",
      style: "normal",
    },
  ]);
});

test("the rule may stand inside a layer", async () => {
  const layer = { type: 0, cssRules: [{ type: 4, cssRules: [italic] }, serif] };
  const made = page([face("error", "italic")], [layer]);
  await retryFailedFonts();
  expect(made.map((x) => x.src)).toEqual(["url(http://folio.test/fonts/folio-serif-italic.woff2)"]);
});

test("a weight counts the same as a word and as a number", async () => {
  const bold = rule({
    "font-family": "Folio Serif",
    "font-weight": "700",
    src: "url(/bold.woff2)",
  });
  const made = page(
    [face("error", "normal", "bold"), face("error", "normal", "400")],
    [bold, serif],
  );
  await retryFailedFonts();
  expect(made.map((x) => x.src)).toEqual([
    "url(http://folio.test/bold.woff2)",
    "url(http://folio.test/fonts/folio-serif.woff2)",
  ]);
});

test("nothing is loaded when no face failed", async () => {
  const made = page([face("loaded"), face("unloaded", "italic")], [serif, italic]);
  await retryFailedFonts();
  expect(made).toEqual([]);
});

test("every face that fails is loaded again, also one that fails late", async () => {
  const faces = [face("loading"), face("loading", "italic")];
  const made = page(faces, [serif, italic]);
  const load = async (font: string) => {
    const [upright, slanted] = faces;
    const wanted = font.startsWith("italic") ? slanted : upright;
    await new Promise((done) => setTimeout(done, wanted === slanted ? 10 : 0));
    wanted.status = "error";
    throw new Error("A network error occurred.");
  };
  Object.assign(document.fonts, { load });
  await loadFonts();
  expect(made.map((x) => x.style)).toEqual(["normal", "italic"]);
});
