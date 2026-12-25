// How a book made from a text is set (textbook.ts, type/): what it looks like in each style, on small pictures of its own
// first page, and the few things there are to change about one. A book lying open is set anew where it lies.
import { ICON } from "./icons.ts";
import { PAPER_TYPES } from "./paper.ts";
import { openPdf, renderPageToCanvas } from "./pdfdoc.ts";
import * as store from "./store.ts";
import { abandon, keepChoice, newChoice, typeset, writtenIn } from "./textbook.ts";
import { CURIOS, lookFor, START, STEPS, STYLES, TYPES } from "./type/styles.ts";
import type { PageLook } from "./type/styles.ts";
import type { BookMeta, BookSource, TextChoice } from "./types.ts";
import { $, choose, esc, fill, slider } from "./ui-common.ts";
import type { UIPart } from "./ui-part.ts";
import { FACE_TILES, SKIN_TILES, tile } from "./ui-pictures.ts";

const NAMES: Record<string, string | string[] | undefined> = {
  novel: "Novel",
  essay: "Essay",
  modern: "Modern",
  classic: "Classic",
  study: "Study",
  antique: "Antique",
  roll: ["Papyrus roll", "c. 100"],
  minuscule: ["Minuscule", "c. 900"],
  eadui: ["English scribe", "c. 1020"],
  gutenberg: ["Gutenberg", "1455"],
  alcala: ["Alcalá", "1514"],
  oxford: ["Oxford", "1670"],
  fraktur: ["Fraktur", "c. 1900"],
  kurrent: ["Kurrent letter", "c. 1850"],
  school: ["School book", "c. 1920"],
  neue: ["New Typography", "1928"],
  typescript: ["Typescript", "c. 1950"],
  song: ["Song print", "c. 1100"],
  sutra: ["Gold on indigo", "c. 1100"],
  shanghai: ["Shanghai", "c. 1930"],
};
const nameOf = (id: string) => ([] as string[]).concat(NAMES[id] || id)[0];
/** What is on or off about a text, and what is a step on a slider. */
type Switch = "even" | "spaced" | "endnotes" | "head" | "hyphens";
type Step = "size" | "lead" | "wide";
const SWITCHES: [key: Switch, name: string][] = [
  ["even", "Even right edge"],
  ["spaced", "Space between paragraphs"],
  ["endnotes", "Notes at the end"],
  ["head", "Title on every page"],
  ["hyphens", "Divide words"],
];
const tidy = (c: TextChoice): TextChoice =>
  Object.fromEntries(
    Object.entries(c).filter(
      ([k, v]) =>
        v !== undefined && v !== (START as TextChoice)[k as Step] && !(k === "easy" && !v),
    ),
  );
const same = (a: TextChoice, b: TextChoice) =>
  JSON.stringify(Object.entries(tidy(a)).sort()) === JSON.stringify(Object.entries(tidy(b)).sort());

/** How a style looks on this book: its first page, and what it lies on. */
type Sample = { canvas: HTMLCanvasElement; under: string; shape: string };
/** The book whose type is being chosen. */
export type Setting = {
  id: string;
  choice: TextChoice;
  /** The pictures made, by what was chosen */
  seen: Map<string, Sample>;
  turn: number;
  /** You said its handwriting may move */
  sure: boolean;
  busy?: boolean;
  /** Something else was chosen while it was being set */
  again?: boolean;
};

// (its data and the other parts' methods: `UI` joins them all. Only the methods here are, so nothing is a field)
/* oxlint-disable typescript/no-unsafe-declaration-merging, typescript/no-empty-object-type */
export interface TypeUI extends UIPart {}
export class TypeUI {
  /** The styles, and what can be changed about the one it has. */
  openType(
    meta: BookMeta | null = this.app.reader.isOpen ? this.app.reader.meta : this.app.currentMeta(),
  ) {
    if (!meta || !meta.text) return;
    const { text } = meta;
    const t: Setting = (this.type = {
      id: meta.id,
      choice: { ...text.choice, style: text.style },
      seen: this.type && this.type.id === meta.id ? this.type.seen : new Map(),
      turn: 0,
      sure: false,
    });
    const pic = (id: string) =>
      `<button type="button" role="radio" data-style="${id}" aria-checked="false"><span class="pg" style="--shape:0.65"></span><small>${esc(nameOf(id))}${Array.isArray(NAMES[id]) ? `<br>${NAMES[id]![1]}` : ""}</small></button>`;
    const suits = (text.suits || []).filter((k) => CURIOS[k] && !CURIOS[k].hidden);
    const body = this.openPanel(
      "type",
      "Type",
      `<div data-pane="now">
         <section><div class="styles" role="radiogroup" aria-label="Style">${Object.keys(STYLES).map(pic).join("")}</div></section>
         ${suits.length ? `<section><button type="button" class="more" data-tab="then"><span>Curiosities</span>${ICON.right}</button></section>` : ""}
         <section id="ty-faces"><div class="faces" role="radiogroup" aria-label="Typeface">${Object.keys(
           TYPES,
         )
           .map(
             (k) =>
               `<button type="button" role="radio" data-face="${k}" aria-checked="false"><i style="${tile("faces", FACE_TILES.indexOf(k), FACE_TILES.length).replace("background-image", "--m").replace("background-size", "--s").replace("background-position", "--at")}"></i><small>${esc(TYPES[k].name)}</small></button>`,
           )
           .join("")}</div></section>
       </div>
       ${suits.length ? `<div data-pane="then"><button type="button" class="more back" data-tab="now">${ICON.left}<span>Curiosities</span></button><section><div class="styles" role="radiogroup" aria-label="Curiosities">${suits.map(pic).join("")}</div></section></div>` : ""}
       <section class="line" id="ty-easy" hidden><span>Easier to read</span><button type="button" class="switch" role="switch" aria-label="Easier to read"></button></section>
       <section id="ty-steps">${(
         [
           ["size", "Size", "small", "large"],
           ["lead", "Space between lines", "tight", "airy"],
           ["wide", "Margins", "narrow", "broad"],
         ] as [Step, string, string, string][]
       )
         .map(([k, name, from, to]) =>
           slider({
             k,
             min: 0,
             max: STEPS[k] - 1,
             step: 1,
             value: t.choice[k] ?? START[k],
             name,
             from,
             to,
           }).replace(
             "</span>",
             `<i style="left:calc(13px + (100% - 26px) * ${(START[k] / (STEPS[k] - 1)).toFixed(4)})"></i></span>`,
           ),
         )
         .join("")}</section>
       <details id="ty-more"><summary>${ICON.right}<span>Details</span></summary>${SWITCHES.map(([k, name]) => `<div class="line" data-line="${k}"><span>${name}</span><button type="button" class="switch" role="switch" data-k="${k}" aria-label="${name}"></button></div>`).join("")}</details>
       <section class="line"><span>New books too</span><button type="button" class="switch" id="ty-new" role="switch" aria-label="Set new books like this"></button></section>
       <div class="confirm" id="ty-sure" hidden><span>Your handwriting moves along with its lines</span><button type="button" class="btn main" data-act="yes" aria-label="Go ahead">${ICON.check}</button><button type="button" class="btn" data-act="no" aria-label="Leave it as it is">${ICON.close}</button></div>`,
      `<button type="button" class="ib" id="ty-own" aria-label="The style as it came" title="The style as it came">${ICON.reset}</button>`,
    );
    this.tabs(body, CURIOS[t.choice.style!] ? "then" : "now", () => this.typePictures());
    // (the panel's body stays when what is in it goes: listened to once)
    body.addEventListener(
      "click",
      (this.pickType ??= (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("button");
        if (!b || this.panelMode !== "type") return;
        const { style, face, k } = b.dataset;
        // (another style comes with its own face and manners; how large you like it, stays)
        if (style && style !== this.type!.choice.style)
          this.setType({
            style,
            type: undefined,
            easy: undefined,
            even: undefined,
            spaced: undefined,
            endnotes: undefined,
            head: undefined,
            hyphens: undefined,
          });
        else if (face) this.setType({ type: face });
        else if (b.role === "switch" && k)
          this.setType({ [k]: b.getAttribute("aria-checked") !== "true" });
      }),
    );
    body
      .querySelector<HTMLElement>("#ty-easy button")!
      .addEventListener("click", () => this.setType({ easy: !t.choice.easy }));
    body.querySelectorAll<HTMLInputElement>("#ty-steps input").forEach((f) => {
      f.addEventListener("input", () => fill(f));
      f.addEventListener("change", () => this.setType({ [f.dataset.k!]: +f.value }));
    });
    $("ty-own").addEventListener("click", () =>
      this.setType(
        Object.fromEntries(
          Object.keys(t.choice)
            .filter((k) => k !== "style")
            .map((k) => [k, undefined]),
        ),
      ),
    );
    $("ty-new").addEventListener("click", () => {
      keepChoice(same(newChoice(), t.choice) ? null : tidy(t.choice));
      this.syncType();
    });
    this.syncType();
  }

  /** What the book is, told as styles.ts wants to know it. */
  typeStory(text: BookSource) {
    const suits = text.suits || [];
    return { lang: text.lang, greek: suits.includes("roll") ? 1 : 0, han: suits.includes("song") };
  }

  syncType() {
    const t = this.type!;
    const { panelBody: body } = this;
    const meta = this.app.metas.find((m) => m.id === t.id);
    if (!meta || this.panelMode !== "type") return;
    const style = t.choice.style!; // (openType has put it there)
    const look = lookFor(t.choice, this.typeStory(meta.text!)) as PageLook; // (a style in columns has none of what is asked here)
    const old = !STYLES[style];
    choose(body, "style", style);
    choose(body, "face", look.type);
    body
      .querySelectorAll<HTMLElement>('[data-pane="now"] #ty-faces')
      .forEach((s) => (s.hidden = old || look.han!));
    $("ty-easy").hidden = !old || !CURIOS[style].easy;
    $("ty-easy").lastElementChild!.setAttribute("aria-checked", String(!!t.choice.easy));
    body.querySelectorAll<HTMLInputElement>("#ty-steps input").forEach((f) => {
      const k = f.dataset.k as Step;
      f.value = String(t.choice[k] ?? START[k]);
      fill(f);
    });
    const now = {
      even: look.justify,
      spaced: !!look.apart,
      endnotes: look.notes === "end",
      head: look.head !== "folio" && look.head !== "none",
      hyphens: look.hyphens,
    };
    $("ty-more").hidden = old;
    for (const [k] of SWITCHES) {
      const line = body.querySelector<HTMLElement>(`[data-line="${k}"]`)!;
      line.hidden =
        (k === "endnotes" && !meta.text!.notes) || (look.han! && (k === "hyphens" || k === "even"));
      line.lastElementChild!.setAttribute("aria-checked", String(!!now[k]));
    }
    $("ty-new").setAttribute("aria-checked", String(same(newChoice(), t.choice)));
  }

  setType(patch: TextChoice) {
    const t = this.type!;
    t.choice = tidy({ ...t.choice, ...patch });
    this.syncType();
    this.resetType();
  }

  /** Set the book as it is asked for now; asked for something else meanwhile, begin again. */
  async resetType(): Promise<void> {
    const t = this.type!;
    if (t.busy) {
      t.again = true;
      return abandon();
    }
    const { app } = this;
    const meta = app.metas.find((m) => m.id === t.id);
    if (!meta || same({ ...meta.text!.choice, style: meta.text!.style }, t.choice))
      return this.typePictures();
    t.busy = true;
    if (!t.sure) {
      const r = app.reader;
      if (await writtenIn(t.id, r.isOpen && r.meta.id === t.id ? r.ink.marks : null)) {
        if (!(await this.typeSure())) {
          t.busy = t.again = false;
          t.choice = { ...meta.text!.choice, style: meta.text!.style };
          return this.syncType();
        }
      }
      t.sure = true;
    }
    const box = () =>
      this.panelMode === "type" && this.type === t
        ? this.panelBody.querySelector<HTMLElement>(`[data-style="${t.choice.style}"]`)!
        : null;
    const show = (x: number) => {
      const b = box();
      if (!b) return;
      b.setAttribute("aria-busy", "true");
      b.style.setProperty("--done", x.toFixed(3));
    };
    show(0);
    try {
      await app.resetText(t.id, t.choice, show);
    } catch (err) {
      if (!t.again) {
        console.error(err);
        this.toast("It could not be set like this", 5000);
        t.choice = { ...meta.text!.choice, style: meta.text!.style };
      }
    }
    t.busy = false;
    this.panelBody
      .querySelectorAll<HTMLElement>("[aria-busy]")
      .forEach((b) => b.removeAttribute("aria-busy"));
    if (t.again) {
      t.again = false;
      return this.resetType();
    }
    if (this.panelMode === "type" && this.type === t) {
      this.syncType();
      this.typePictures();
    }
  }

  typeSure() {
    const box = $("ty-sure");
    if (!box) return Promise.resolve(false);
    box.hidden = false;
    box.scrollIntoView({ block: "nearest", behavior: "smooth" });
    return new Promise<boolean>((ok) => {
      box.onclick = (e) => {
        const b = (e.target as HTMLElement).closest<HTMLElement>("[data-act]");
        if (!b) return;
        box.hidden = true;
        ok(b.dataset.act === "yes");
      };
    });
  }

  /** The styles' pictures: this book's first page in each, the one it has first. */
  async typePictures() {
    const t = this.type!;
    const { panelBody: body } = this;
    const turn = ++t.turn;
    const meta = this.app.metas.find((m) => m.id === t.id);
    const here = () => this.panelMode === "type" && this.type === t && t.turn === turn && !t.busy;
    if (!meta || !here()) return;
    const { size, lead, wide } = t.choice;
    const pics = [
      ...body.querySelectorAll<HTMLElement>("[data-pane]:not([hidden]) [data-style]"),
    ].sort((a, b) => +(b.dataset.style === t.choice.style) - +(a.dataset.style === t.choice.style));
    for (const b of pics) {
      const { style } = b.dataset;
      const choice = style === t.choice.style ? t.choice : tidy({ style, size, lead, wide });
      const key = JSON.stringify(Object.entries(choice).sort());
      let c = t.seen.get(key);
      if (!c) {
        try {
          c = await this.typePicture(meta, choice);
        } catch (err) {
          if (here()) console.warn("sample", style, err);
        }
        if (!c) continue;
        t.seen.set(key, c);
        if (t.seen.size > 60) t.seen.delete(t.seen.keys().next().value!);
      }
      if (!here()) return;
      const pg = b.querySelector<HTMLElement>(".pg")!;
      pg.style.cssText = `--shape:${c.shape};${c.under}`;
      pg.replaceChildren(c.canvas);
    }
  }

  async typePicture(meta: BookMeta, choice: TextChoice): Promise<Sample> {
    const file = async () => {
      const { src, srcName } = (await store.getMade(meta.id))!; // (it was made here, so what from was kept)
      return { name: srcName!, bytes: await src!.arrayBuffer() };
    };
    const made = await typeset({ key: meta.fingerprint!, file, choice, only: 1 });
    const doc = await openPdf(made.pdf);
    try {
      const n = made.rtl ? doc.numPages : 1;
      const vp = (await doc.getPage(n)).getViewport({ scale: 1 });
      const w = Math.round(112 * Math.min(3, window.devicePixelRatio || 1));
      const canvas = await renderPageToCanvas(doc, n, w, Math.round((w * vp.height) / vp.width));
      const sheet = made.sheet && made.sheet.type;
      const k = SKIN_TILES.indexOf(sheet!);
      // (gold is laid on its blue, not printed into it)
      if (sheet === "indigo") canvas.style.mixBlendMode = "screen";
      const under =
        k >= 0
          ? tile("skins", k, SKIN_TILES.length, 0.015)
          : `background:${(PAPER_TYPES[sheet!] || PAPER_TYPES.wove).tint}`;
      return { canvas, under, shape: (vp.width / vp.height).toFixed(4) };
    } finally {
      doc.destroy();
    }
  }
}
