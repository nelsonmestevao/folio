// The fonts the canvas draws with (their @font-face rules are in assets/css/engine.css; the typewriter's letters are the
// typesetter's own, in /media/type).

import { openFace } from "./type/faces.ts";

const FACES = [
  '400 40px "Folio Serif"',
  'italic 400 40px "Folio Serif"',
  '400 40px "Folio Caps"',
  '400 40px "Folio Display"',
  'italic 400 40px "Folio Display"',
];

/** Loads every face the canvas needs, those that failed once more. */
export async function loadFonts() {
  await Promise.allSettled(FACES.map((face) => document.fonts.load(face))); // (all of them: one that fails is known at once, another late)
  await retryFailedFonts();
}

const norm = (v: string) =>
  String(v || "")
    .replace(/['"]/g, "")
    .trim()
    .toLowerCase();

/** A weight as a number: a browser may say "normal" for a face whose rule has none. */
const weightOf = (v: string) => {
  const w = norm(v) || "normal";
  return w === "normal" ? "400" : w === "bold" ? "700" : w;
};

/** The @font-face rules among these, also those inside a layer or another group. */
function facesIn(list: CSSRuleList): CSSFontFaceRule[] {
  return [...list].flatMap((r) => {
    if (r.type === CSSRule.FONT_FACE_RULE) return [r as CSSFontFaceRule];
    return "cssRules" in r ? facesIn((r as CSSGroupingRule).cssRules) : [];
  });
}

/**
 * A font face that failed to load (a hiccup while the offline cache was filling, say) stays failed for the
 * whole visit, and the browser quietly draws with Georgia or the system mono instead. Load any such face again
 * from its own @font-face rule before the first spine or title is drawn.
 */
export async function retryFailedFonts() {
  const failed = [...document.fonts].filter((f) => f.status === "error");
  if (!failed.length) return;
  const rules: CSSFontFaceRule[] = [];
  for (const sheet of document.styleSheets) {
    let list: CSSRuleList;
    try {
      list = sheet.cssRules;
    } catch {
      continue;
    }
    rules.push(...facesIn(list));
  }
  const jobs: Promise<unknown>[] = [];
  for (const f of failed) {
    for (const r of rules) {
      const st = r.style;
      if (norm(st.getPropertyValue("font-family")) !== norm(f.family)) continue;
      if (weightOf(st.getPropertyValue("font-weight")) !== weightOf(f.weight)) continue;
      if (norm(st.getPropertyValue("font-style") || "normal") !== norm(f.style)) continue;
      const m = /url\((['"]?)(.*?)\1\)/.exec(st.getPropertyValue("src"));
      if (!m) continue;
      const url = new URL(m[2], r.parentStyleSheet!.href || location.href).href;
      const range = st.getPropertyValue("unicode-range");
      const face = new FontFace(f.family, `url(${url})`, {
        weight: f.weight,
        style: f.style,
        ...(range ? { unicodeRange: range } : {}),
      });
      document.fonts.add(face);
      jobs.push(face.load().catch(() => {}));
    }
  }
  await Promise.all(jobs);
}

let typewriter: Promise<boolean> | null = null;

/** The letters of typed notes, for the canvas and the editor. True once they are there. */
export function loadTypewriter() {
  typewriter ??= Promise.all([
    fetchTypewriter("courier-r"),
    fetchTypewriter("courier-b"),
    document.fonts.load('20px "Caveat"'),
  ])
    .then(() => true)
    .catch((err) => {
      console.warn("typewriter", err); // (until they come, the notes are drawn in another font)
      typewriter = null;
      return false;
    });
  return typewriter;
}

async function fetchTypewriter(name: "courier-r" | "courier-b") {
  const bold = name === "courier-b";
  const weight = bold ? "700" : "400";
  const { ttf } = await openFace(name, async () => {
    const r = await fetch(bold ? "/media/type/courier-b.bin" : "/media/type/courier-r.bin");
    if (!r.ok) throw new Error(name + " is missing");
    return new Uint8Array(await r.arrayBuffer());
  });
  document.fonts.add(await new FontFace("Folio Typewriter", ttf, { weight }).load());
  return true;
}
