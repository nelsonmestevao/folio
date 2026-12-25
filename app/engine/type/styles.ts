// How a text may be made into a book: a few styles, named for the kind of book they make, most of them of our own time. A
// style decides everything there is to decide; the reader may change the few things that matter to them, and the rest follows.
// Beside them a cabinet of curiosities: how a page looked before there were books like ours. Each says for which texts it is
// (`suits`), and `easy` is what it becomes when it should only be looked at like that, not deciphered.

import type { PaperChoice, Rgb, TextChoice } from "../types.ts";
import type { Ornament } from "./ornaments.ts";
import type { Block, Story } from "./story.ts";

/** How a line is set: size (of the text's), track (space between its letters), d: in the headings' own face … */
export type LineStyle = {
  size: number;
  track?: number;
  up?: 0 | 1;
  /** Small capitals; italic; bold; the headings' face; letters set apart */
  sc?: 0 | 1;
  i?: 0 | 1;
  b?: 0 | 1;
  d?: 0 | 1;
  wide?: 0 | 1;
  left?: 1;
  /** Empty lines before and after it */
  before?: number;
  after?: number;
};
/** Where all chapters follow each other (`running`) it needs no more than the title. */
type Opening = {
  /** At the left, not in the middle */
  left?: 1;
  /** How many lines down the page it begins */
  sink?: number;
  /** “CHAPTER IV” over the chapter's name */
  number?: LineStyle;
  title: LineStyle;
  rule?: Ornament | "full" | "bar" | null;
  after?: number;
};
type HeadStyle = Omit<LineStyle, "left"> & {
  /** At the outer edge */
  side?: 1;
  /** The page's number stands at the foot; or is so large */
  foot?: 1;
  folio?: number;
  rule?: 1;
  bar?: 1;
};
type TitleStyle = LineStyle & {
  /** How far down the page */
  at: number;
  bar?: 1;
  subI?: 1;
  device?: Ornament;
  authorFirst?: boolean;
  /** “by”, in each language */
  by?: Record<string, string>;
};
/** The names of the faces' files. Without r: Garamond's. */
export type FaceNames = {
  r?: string;
  i?: string;
  b?: string;
  d?: string;
  db?: string;
  init?: string;
  greek?: string | null;
  greekScale?: number;
  spare?: string[];
  holes?: string;
  plain?: boolean;
  roman?: boolean | "greek";
  mono?: boolean;
};
type Base = {
  page: [number, number];
  measure: number;
  depth: number;
  top: number;
  inner: number;
  size: number;
  lead: number;
  noteSize: number;
  space: number;
  stop: number;
  thin: number;
  indent: number;
  indentFirst: boolean;
  indentAll: boolean;
  apart: number;
  justify: boolean;
  hyphens: boolean;
  hyphenCost: number;
  hang: number;
  give: number;
  verse: number;
  leadCaps: boolean;
  /** How many lines high a chapter's first letter is */
  initial: number;
  /** Chapters begin on a right-hand page */
  recto: boolean;
  quietOpening: boolean;
  /** What stands over the pages: a title, only the number, nothing */
  head: "title" | "folio" | "none";
  headLeft: "title" | "author";
  folioLining: boolean;
  leaders: boolean;
  noteRule: "none" | "short" | "full" | "bar";
  breakMark: Ornament;
};
/** What only some styles have. */
type More = {
  /** One of TYPES, and a face for its headings */
  type?: string;
  heading?: string;
  faces?: FaceNames;
  typeName?: string | Record<string, string>;
  title?: TitleStyle;
  columns?: number;
  gutter?: number;
  /** Without spaces between the words */
  nospace?: boolean;
  /** Between who speaks: a stroke in the margin */
  paragraphos?: boolean;
  unquoted?: true | "greek";
  numerals?: "greek" | "letters" | null;
  /** Words are cut without a hyphen */
  noHyphen?: boolean;
  notes?: "end" | "foot";
  noteLead?: number;
  /** Notes stand in the margin: its width, and how far off (mm) */
  side?: { w: number; gap: number };
  paper?: string;
  sheet?: PaperChoice;
  ground?: "parchment" | "school";
  ink?: Rgb;
  red?: Rgb;
  /** The first letter stands out in the margin, so large */
  ekthesis?: number;
  longs?: boolean;
  /** Capitals have a stroke of red */
  touch?: boolean;
  noCaps?: boolean;
  lowQuotes?: boolean;
  lower?: boolean;
  noSmall?: boolean;
  /** Which leaves stand before the text; missing: all of them */
  front?: "none" | "title";
  /** Chapters follow each other on the page */
  running?: boolean;
  frame?: boolean;
  catchword?: boolean;
  emph?: "wide";
  /** Written by hand; what is stressed is underlined */
  hand?: boolean;
  under?: boolean;
  /** Every letter as wide; as a typewriter writes */
  fixed?: boolean;
  typed?: boolean;
  numbers?: "dash";
  /** The text is Chinese */
  han?: boolean;
  han0?: "kai" | "song";
};
type Setting = Base &
  More & { headStyle: HeadStyle; opening: Opening; heads: Partial<LineStyle>[] };
/** What it becomes for a text that is mostly verse; when it should be easy to read */
type Ways = { poem?: Partial<Setting>; easy?: Partial<Setting> };
/** What is asked of a text before a style is chosen. */
type Kind = Pick<Story, "greek" | "han"> & { lang?: string };
type Curio = { suits: (story: Kind) => boolean; hidden?: boolean };
/** Chinese in columns (columns.ts), which has its own measures. */
type InColumns = {
  columnar: "song" | "sutra" | "shanghai";
  han0?: "kai" | "song";
  paper?: string;
  sheet?: PaperChoice;
};
type Lined = Setting & Ways & { columnar?: undefined };
type ColumnCurio = InColumns & { [P in Exclude<keyof Lined, keyof InColumns>]?: undefined };

/** All there is to know to set a book … */
export type PageLook = Lined & { id: string };
/** … in columns: k: the reader's steps */
export type ColumnLook = InColumns & {
  id: string;
  k: { size: number; lead: number; wide: number };
  easy: boolean;
  faces: FaceNames;
  hyphens: boolean;
};

const base: Base = {
  page: [130, 204], // mm
  measure: 96,
  depth: 158, // of the type, without its running head
  top: 13, // paper above the running head
  inner: 0.44, // the inner margin's share of the paper beside the type
  size: 10.2, // points
  lead: 1.32,
  noteSize: 0.82,
  space: 0.25, // between words, em
  stop: 1, // … after a full stop, times as much
  thin: 0, // before ; : ! ?
  indent: 1.2,
  indentFirst: false,
  indentAll: false,
  apart: 0, // space between paragraphs, lines (instead of an indent)
  justify: true,
  hyphens: true,
  hyphenCost: 55,
  hang: 0.8,
  give: 0.015,
  verse: 0.96,
  leadCaps: false,
  initial: 0,
  recto: false,
  quietOpening: false,
  head: "title",
  headLeft: "title",
  folioLining: true,
  leaders: false,
  noteRule: "none",
  breakMark: "star",
};
/** The faces a book may be set in: how large each looks (its x-height), and which Greek stands beside it. */
export const TYPES: Record<
  string,
  { name: string; xh: number; greek?: string; greekScale?: number }
> = {
  garamond: { name: "EB Garamond", xh: 0.406 },
  source: { name: "Source Serif", xh: 0.5, greek: "didot-r", greekScale: 1.08 },
  basker: { name: "Libre Baskerville", xh: 0.53, greek: "didot-r", greekScale: 1.14 },
  termes: { name: "Termes", xh: 0.45, greek: "didot-r", greekScale: 0.98 },
  modern: { name: "Old Standard", xh: 0.456, greek: "porson-r", greekScale: 1.1 },
  noto: { name: "Noto Serif", xh: 0.536 },
  inter: { name: "Inter", xh: 0.546 },
  jost: { name: "Jost", xh: 0.46, greek: "inter-r", greekScale: 0.86 },
  courier: { name: "Courier Prime", xh: 0.451, greek: "didot-r", greekScale: 0.98 },
};
const face = (n: string, more: { d: string } | null): FaceNames => ({
  r: n + "-r",
  i: n === "courier" ? "courier-r" : n + "-i",
  b: n + "-b",
  greek: TYPES[n].greek || null,
  greekScale: TYPES[n].greekScale || 1,
  ...more,
});

// the six: a novel as it is printed now
export const STYLES: Record<string, Lined> = {
  novel: {
    ...base,
    type: "garamond",
    page: [129, 198],
    measure: 95,
    depth: 152,
    size: 11.4,
    lead: 1.26,
    folioLining: false,
    headStyle: { size: 0.72, up: 1, track: 0.12, foot: 1 },
    opening: {
      sink: 4.5,
      number: { size: 1.05, track: 0.02, after: 0.5 },
      title: { size: 1.75, i: 1 },
      rule: null,
      after: 2.6,
    },
    heads: [{}, { size: 1, i: 1, before: 2, after: 1 }, { size: 1, i: 1, before: 1, after: 1 }],
    title: { size: 2.6, track: 0.01, at: 0.2 },
  },
  // essays, history, science for everyone: a plain roman under strong headings
  essay: {
    ...base,
    type: "source",
    heading: "source-b",
    page: [138, 212],
    measure: 100,
    depth: 164,
    size: 9.8,
    lead: 1.46,
    headStyle: { size: 0.78, side: 1, folio: 0.84 },
    opening: {
      left: 1,
      sink: 2.2,
      number: { size: 1.1, d: 1, after: 0.3 },
      title: { size: 2.4, d: 1 },
      rule: null,
      after: 2.6,
    },
    heads: [
      {},
      { size: 1.18, d: 1, left: 1, before: 1, after: 0 },
      { size: 1, d: 1, left: 1, before: 1, after: 0 },
    ],
    title: { size: 3, d: 1, left: 1, at: 0.12 },
  },
  // no serifs, no indents, lines as long as they turn out
  modern: {
    ...base,
    type: "inter",
    heading: "inter-h",
    page: [142, 210],
    measure: 97,
    depth: 160,
    inner: 0.52,
    size: 8.9,
    lead: 1.6,
    justify: false,
    hyphens: false,
    apart: 0.5,
    headStyle: { size: 0.78, side: 1, foot: 1 },
    opening: {
      left: 1,
      sink: 1,
      number: { size: 4.4, d: 1, after: 1 },
      title: { size: 1.75, d: 1 },
      rule: null,
      after: 2,
    },
    heads: [
      {},
      { size: 1.04, d: 1, left: 1, before: 1, after: 0 },
      { size: 1, b: 1, left: 1, before: 1, after: 0 },
    ],
    title: { size: 3.2, d: 1, left: 1, at: 0.1 },
    breakMark: "none",
  },
  // balanced on its middle line, capitals, an initial: the twentieth century's good books
  classic: {
    ...base,
    type: "basker",
    page: [126, 196],
    measure: 91,
    depth: 150,
    size: 8.7,
    lead: 1.5,
    leadCaps: true,
    initial: 2,
    headStyle: { size: 0.76, up: 1, track: 0.1 },
    opening: {
      sink: 3.6,
      number: { size: 0.95, up: 1, track: 0.14, after: 0.6 },
      title: { size: 1.3, up: 1, track: 0.09 },
      rule: null,
      after: 2,
    },
    heads: [
      {},
      { size: 0.9, up: 1, track: 0.08, before: 2, after: 1 },
      { size: 1, i: 1, before: 1, after: 1 },
    ],
    title: { size: 2, up: 1, track: 0.08, at: 0.16 },
    noteRule: "short",
  },
  // for working with: more on a page, room at the edge for a pencil, notes close by
  study: {
    ...base,
    type: "termes",
    heading: "heros-b",
    page: [148, 215],
    measure: 102,
    depth: 174,
    inner: 0.36,
    size: 10,
    lead: 1.24,
    headStyle: { size: 0.74, d: 1, side: 1, rule: 1, folio: 0.8 },
    opening: {
      left: 1,
      sink: 0.6,
      number: { size: 1, d: 1, after: 0 },
      title: { size: 1.7, d: 1 },
      rule: null,
      after: 1.4,
    },
    heads: [
      {},
      { size: 1.02, d: 1, left: 1, before: 1, after: 0 },
      { size: 1, i: 1, left: 1, before: 1, after: 0 },
    ],
    title: { size: 2.4, d: 1, left: 1, at: 0.12 },
    noteRule: "full",
  },
  // as it was done around 1900, for whoever likes that
  antique: {
    ...base,
    type: "modern",
    page: [126, 196],
    measure: 93,
    depth: 150,
    size: 10.4,
    lead: 1.18,
    stop: 1.5,
    thin: 0.07,
    indent: 1.7,
    hang: 0.4,
    leadCaps: true,
    leaders: true,
    headStyle: { size: 0.84, up: 1, track: 0.09, rule: 1, folio: 0.98 },
    opening: {
      sink: 3.4,
      number: { size: 1.02, up: 1, track: 0.1, after: 0.5 },
      title: { size: 1.26, up: 1, track: 0.07 },
      rule: "short",
      after: 1.8,
    },
    heads: [
      {},
      { size: 1.04, up: 1, track: 0.07, before: 2, after: 1 },
      { size: 1, wide: 1, before: 2, after: 1 },
    ],
    title: { size: 2, up: 1, track: 0.07, at: 0.16, device: "swelled" },
    noteRule: "short",
    breakMark: "stars",
  },
};

const greek = (s: Kind) => (s.greek || 0) > 0.5;
const latin = (s: Kind) => !greek(s) && !s.han;
const german = (s: Kind) => /^de/.test(s.lang || "") && !s.han;
const chinese = (s: Kind) => !!s.han;
const RED: Rgb = [0.6, 0.13, 0.08];
const plainHeads: Pick<
  Setting,
  | "lower"
  | "top"
  | "head"
  | "front"
  | "running"
  | "breakMark"
  | "indent"
  | "folioLining"
  | "headStyle"
  | "opening"
> = {
  lower: true,
  top: 20,
  head: "none",
  front: "none",
  running: true,
  breakMark: "none",
  indent: 0,
  folioLining: true,
  headStyle: { size: 1 },
  opening: { title: { size: 1.3, after: 1 }, number: { size: 1 }, sink: 0, after: 1 },
};

export const CURIOS: Record<string, Curio & (Lined | ColumnCurio)> = {
  // a book roll of about AD 100: capitals, one after another, in narrow columns
  roll: {
    ...base,
    ...plainHeads,
    suits: greek,
    faces: { r: "roll-r", spare: ["eadui-r"], roman: "greek" },
    page: [152, 206],
    measure: 130,
    columns: 2,
    gutter: 11,
    depth: 164,
    inner: 0.5,
    size: 11.4,
    lead: 1.24,
    nospace: true,
    justify: false,
    // (every verse has a line of its own, however long: such a column is a wide one)
    poem: { columns: 1, measure: 108, inner: 0.5, size: 12.4, verse: 1 },
    paragraphos: true,
    unquoted: "greek",
    numerals: "greek",
    noHyphen: true,
    hang: 0,
    notes: "end",
    paper: "papyrus",
    ink: [0.15, 0.12, 0.1],
    opening: { title: { size: 1.15, after: 2 } },
    heads: [{}, { size: 1, before: 1, after: 1 }, { size: 1, before: 1, after: 1 }],
    easy: { nospace: false },
  },
  // Constantinople, about 900: the new small letters, joined; beginnings out in the margin; notes round the text
  minuscule: {
    ...base,
    ...plainHeads,
    suits: greek,
    faces: { r: "minuscule-r", spare: ["eadui-r"], roman: "greek" },
    page: [150, 208],
    measure: 92,
    depth: 162,
    inner: 0.3,
    size: 15,
    lead: 1.3,
    space: 0.2,
    noHyphen: true,
    hang: 0.3,
    noteSize: 0.62,
    side: { w: 28, gap: 6 },
    unquoted: true,
    numerals: "greek",
    ground: "parchment",
    paper: "parchment",
    ink: [0.27, 0.16, 0.09],
    red: RED,
    ekthesis: 1.45,
    heads: [{}, { size: 1, before: 1, after: 1 }, { size: 1, before: 1, after: 0 }],
    easy: {
      faces: { r: "minuscule-r", spare: ["eadui-r"], roman: "greek", plain: true },
      space: 0.3,
    },
  },
  // Canterbury, about 1020: round letters written slowly, titles in red
  eadui: {
    ...base,
    ...plainHeads,
    suits: latin,
    numerals: "letters",
    faces: { r: "eadui-r" },
    page: [150, 208],
    measure: 100,
    depth: 162,
    inner: 0.36,
    size: 17,
    lead: 1.12,
    noHyphen: true,
    notes: "end",
    ground: "parchment",
    paper: "parchment",
    ink: [0.2, 0.13, 0.09],
    red: RED,
    ekthesis: 1.5,
    longs: true,
    unquoted: true,
    heads: [{}, { size: 1, before: 1, after: 1 }, { size: 1, before: 1, after: 0 }],
    easy: { longs: false },
  },
  // Mainz, 1455: two columns of forty-two lines, black, the headings red
  gutenberg: {
    ...base,
    ...plainHeads,
    suits: latin,
    faces: { r: "textura-r", spare: ["fraktur-r"], holes: "#$%()+0<=>[]{}", roman: true },
    page: [160, 228],
    measure: 114,
    columns: 2,
    gutter: 8.6,
    depth: 181.4, // (42 lines)
    inner: 0.4,
    size: 11.6,
    lead: 1.05,
    top: 18,
    touch: true,
    space: 0.2,
    hang: 1,
    hyphenCost: 20,
    notes: "end",
    red: [0.66, 0.12, 0.08],
    initial: 2,
    longs: true,
    unquoted: true,
    noCaps: true,
    numerals: "letters",
    paper: "laid",
    heads: [{}, { size: 1, before: 1, after: 0 }, { size: 1, before: 1, after: 0 }],
    // (its numbers in figures, its letters not joined)
    easy: {
      faces: {
        r: "textura-r",
        spare: ["fraktur-r"],
        holes: "#$%()+0123456789<=>[]{}",
        plain: true,
      },
      longs: false,
      lead: 1.14,
      numerals: null,
    },
  },
  // Alcalá, 1514: the first Greek of the New Testament in print
  alcala: {
    ...base,
    suits: greek,
    // (as in its New Testament: no breathings, and one accent, where a word has more than one syllable)
    faces: { r: "fell-r", greek: "polyglot-r", spare: ["didot-r"], mono: true },
    page: [146, 208],
    measure: 98,
    depth: 160,
    size: 12.4,
    lead: 1.3,
    front: "none",
    noHyphen: true,
    numerals: "greek",
    initial: 3,
    paper: "laid",
    headStyle: { size: 0.9, side: 1 },
    opening: {
      sink: 1,
      number: { size: 1, after: 0.4 },
      title: { size: 1.35 },
      rule: null,
      after: 1.6,
    },
    heads: [{}, { size: 1.1, before: 1, after: 1 }, { size: 1, before: 1, after: 0 }],
    breakMark: "none",
    easy: { faces: { r: "garamond-r", greek: null }, size: 12 },
  },
  // Oxford, the 1680s: Bishop Fell's types, the long ſ, the next page's first word at the foot
  oxford: {
    ...base,
    suits: latin,
    faces: { r: "fell-r", i: "fell-i", greek: "didot-r", greekScale: 0.96 },
    typeName: {
      en: "Set in the types of Dr John Fell",
      de: "Gesetzt aus den Typen von Dr. John Fell",
      fr: "Composé avec les caractères du Dr John Fell",
      it: "Composto con i caratteri del Dr. John Fell",
      es: "Compuesto con los tipos del Dr. John Fell",
    },
    page: [130, 200],
    measure: 95,
    depth: 154,
    size: 11.6,
    lead: 1.12,
    stop: 1.6,
    thin: 0.08,
    indent: 1.6,
    folioLining: false,
    front: "title",
    frame: true,
    paper: "laid",
    longs: true,
    catchword: true,
    initial: 3,
    leadCaps: true,
    headStyle: { size: 1.02, i: 1 },
    opening: {
      sink: 1.6,
      number: { size: 1.2, up: 1, track: 0.12, after: 0.4 },
      title: { size: 1.4, i: 1 },
      rule: "full",
      after: 1.4,
    },
    heads: [{}, { size: 1.1, i: 1, before: 1, after: 1 }, { size: 1, i: 1, before: 1, after: 0 }],
    title: { size: 2.5, up: 1, track: 0.09, at: 0.12, subI: 1, device: "fleuron" },
    breakMark: "stars",
    easy: { longs: false, catchword: false },
  },
  // a German book of the nineteenth century
  fraktur: {
    ...base,
    suits: german,
    faces: { r: "fraktur-r", greek: "didot-r", greekScale: 1.1 },
    typeName: "Fraktur",
    noCaps: true,
    page: [120, 188],
    measure: 89,
    depth: 144,
    size: 10.4,
    lead: 1.2,
    stop: 1.3,
    indent: 1.7,
    emph: "wide",
    lower: true,
    longs: true,
    initial: 2,
    paper: "antique",
    headStyle: { size: 0.95, rule: 1 },
    opening: {
      sink: 3,
      number: { size: 1.35, after: 0.5 },
      title: { size: 1.75 },
      rule: "swelled",
      after: 1.8,
    },
    heads: [{}, { size: 1.25, before: 2, after: 1 }, { size: 1, wide: 1, before: 1, after: 1 }],
    title: { size: 3, track: 0, at: 0.16, device: "swelled" },
    noteRule: "short",
    breakMark: "stars",
    easy: { longs: false },
  },
  // a letter written with a pointed pen
  kurrent: {
    ...base,
    ...plainHeads,
    suits: german,
    faces: { r: "kurrent-r", spare: ["school-r"] },
    noCaps: true,
    lowQuotes: true,
    page: [142, 214],
    measure: 112,
    depth: 178,
    inner: 0.5,
    size: 21,
    lead: 1.24,
    space: 0.3,
    justify: false,
    indent: 1.4,
    hand: true,
    under: true,
    longs: true,
    notes: "end",
    paper: "letter",
    ink: [0.12, 0.13, 0.24],
    opening: { title: { size: 1.22, after: 1 } },
    heads: [
      {},
      { size: 1.05, before: 1, after: 0, left: 1 },
      { size: 1, before: 1, after: 0, left: 1 },
    ],
    easy: { faces: { r: "fell-i" }, size: 13.4, lead: 1.55, longs: false },
  },
  // a school exercise book of the 1920s: Sütterlin's letters between four lines
  school: {
    ...base,
    ...plainHeads,
    suits: german,
    faces: { r: "school-r", spare: ["kurrent-r"] },
    noCaps: true,
    lowQuotes: true,
    page: [150, 208],
    measure: 114,
    depth: 170,
    inner: 0.62,
    size: 19,
    lead: 1.12,
    space: 0.36,
    justify: false,
    hand: true,
    under: true,
    longs: true,
    notes: "end",
    ground: "school",
    ink: [0.1, 0.13, 0.36],
    opening: { title: { size: 1, after: 1 } },
    heads: [{}, { size: 1, before: 1, after: 0 }, { size: 1, before: 1, after: 0, left: 1 }],
    easy: { faces: { r: "fell-i" }, size: 14, lead: 1.52, longs: false },
  },
  // Berlin, 1928: no serifs, nothing in the middle, heavy bars
  neue: {
    ...base,
    suits: latin,
    type: "jost",
    heading: "jost-b",
    page: [148, 210],
    measure: 96,
    depth: 162,
    inner: 0.62,
    size: 10.6,
    lead: 1.32,
    indent: 0,
    apart: 0.5,
    justify: false,
    headStyle: { size: 0.84, d: 1, side: 1, bar: 1 },
    opening: {
      left: 1,
      sink: 0.4,
      number: { size: 1.3, d: 1, after: 0 },
      title: { size: 2.1, d: 1 },
      rule: "bar",
      after: 1.6,
    },
    heads: [
      {},
      { size: 1.12, d: 1, left: 1, before: 1, after: 0 },
      { size: 1, d: 1, left: 1, before: 1, after: 0 },
    ],
    title: { size: 3.8, d: 1, left: 1, at: 0.24, bar: 1 },
    breakMark: "none",
    noteRule: "bar",
    noSmall: true,
  },
  // a manuscript as it went to the publisher
  typescript: {
    ...base,
    suits: latin,
    type: "courier",
    page: [150, 212],
    measure: 114,
    depth: 178,
    inner: 0.56,
    size: 8.8,
    lead: 1.85,
    space: 0.6,
    fixed: true,
    stop: 2,
    indent: 3,
    indentFirst: true,
    justify: false,
    hyphens: false,
    hang: 0,
    typed: true,
    under: true,
    notes: "end",
    head: "none",
    numbers: "dash",
    front: "title",
    ink: [0.13, 0.13, 0.15],
    headStyle: { size: 1 },
    opening: {
      sink: 3,
      number: { size: 1, up: 1, after: 0.6 },
      title: { size: 1, up: 1 },
      rule: null,
      after: 2,
    },
    heads: [
      {},
      { size: 1, up: 1, before: 1, after: 1 },
      { size: 1, b: 1, left: 1, before: 1, after: 0 },
    ],
    title: { size: 1, up: 1, track: 0, at: 0.36 },
    breakMark: "stars",
    noSmall: true, // (a typewriter has one size)
    easy: { typed: false, lead: 1.95, size: 9.4 },
  },
  // a Song print of the thirteenth century: from right to left, a rule between the columns, notes in two small rows
  song: { suits: chinese, columnar: "song", han0: "kai", paper: "bamboo" },
  // gold on blue, seventeen signs to a column
  sutra: { suits: chinese, columnar: "sutra", han0: "kai", paper: "indigo" },
  // Shanghai, the 1930s: metal type in columns
  shanghai: { suits: chinese, columnar: "shanghai" },
};

const DATED =
  /\b(?:jan|jän|feb|mar|mär|apr|ma[iy]|jun|jul|aug|sep|o[ck]t|nov|de[cz])[a-zä]*\b|^\W*(?:den|am|the)?\s*\d{1,2}\.\s*\d{1,2}\./i;
/** Which style becomes a text best, by itself: never a curiosity. */
export function suggest(story: Story) {
  const b = story.blocks;
  const said = (x: Block) => (x.runs || []).map((r) => r.t || "").join("");
  const heads = b.filter((x) => x.k === "h" && !x.join);
  const inner = heads.filter((x) => !x.open);
  const words = b.reduce((n, x) => n + said(x).length, 0) / 6;
  const notes = story.notes.size;
  const tables = b.filter((x) => x.k === "table").length;
  const plain = b.filter((x) => x.k === "p");
  const talk = plain.filter((x) => /^[„“"«»‚‘—–]/.test(said(x))).length / (plain.length || 1);
  const per = (n: number) => (10000 * n) / (words + 1); // in ten thousand words
  // (a play whose lines were set as tables)
  if (tables > 100 && tables > 0.4 * plain.length) return "classic";
  if ((tables > 5 && per(tables) > 3) || (notes > 60 && per(notes) > 30)) return "study";
  if (talk > 0.3) return "novel";
  // (letters, a diary)
  if (inner.length > 8 && inner.filter((x) => DATED.test(said(x))).length > 0.6 * inner.length)
    return "novel";
  if (inner.length > 8 || notes > 12 || (heads.length > 6 && per(heads.length) > 3.6 && talk < 0.1))
    return "essay";
  // the ancients
  if ((story.greek || 0) > 0.5 || /^(la|grc)/.test(story.lang || "")) return "classic";
  return talk < 0.02 && heads.length > 6 && per(heads.length) > 2.5 ? "essay" : "novel";
}

const SIZES = [0.86, 0.93, 1, 1.08, 1.17, 1.28, 1.42];
const LEADS = [0.9, 1, 1.12, 1.26];
const WIDTHS = [1.09, 1, 0.9];
export const STEPS = { size: SIZES.length, lead: LEADS.length, wide: WIDTHS.length };
export const START = { size: 2, lead: 1, wide: 1 };

/**
 * All there is to know for a book: choice { style, easy, type, size, lead, wide (steps; see START), even, spaced, endnotes,
 * head, hyphens (true, false, or nothing: the style's own) }.
 */
export function lookFor(
  choice: TextChoice,
  story: Kind & { blocks?: Block[] },
): PageLook | ColumnLook {
  const want = choice.style ?? "";
  // (who asks without the text itself, as the panel does, names a style that suits it)
  const id =
    STYLES[want] || (CURIOS[want] && CURIOS[want].suits(story)) ? want : suggest(story as Story);
  const own = STYLES[id] || CURIOS[id];
  if (own.columnar) {
    const look: ColumnLook = {
      ...base,
      ...own,
      columnar: own.columnar,
      id,
      k: {
        size: SIZES[choice.size ?? START.size],
        lead: LEADS[choice.lead ?? START.lead],
        wide: WIDTHS[choice.wide ?? START.wide],
      },
      easy: !!choice.easy,
      faces: {},
    };
    return look;
  }
  let look: PageLook = { ...base, ...own, id };
  if (choice.easy && own.easy) look = { ...look, ...own.easy };
  if (look.poem && story.blocks) {
    const p = story.blocks.filter((b) => b.k === "p");
    if (p.filter((b) => b.cls === "verse").length > 0.6 * p.length)
      look = { ...look, ...look.poem };
  }
  if (look.type) {
    const t = STYLES[id] && choice.type && TYPES[choice.type] ? choice.type : look.type;
    look.faces = face(t, look.heading ? { d: t === look.type ? look.heading : t + "-b" } : null);
    look.size *= (TYPES[look.type].xh / TYPES[t].xh) ** 0.92;
    look.typeName = TYPES[t].name;
    look.type = t;
  }
  const s = SIZES[choice.size ?? START.size];
  const l = LEADS[choice.lead ?? START.lead];
  const w = WIDTHS[choice.wide ?? START.wide];
  look.size *= s;
  // (a larger letter wants a little less between its lines)
  look.lead *= l * (s > 1 ? 1 - (s - 1) * 0.14 : 1);
  look.measure = Math.min(
    look.measure * (w * (s > 1.1 && w >= 1 ? 1.04 : 1)),
    look.page[0] - (look.side ? look.side.w + look.side.gap + 16 : 16),
  );
  look.depth = Math.min(
    look.depth * (w > 1 ? 1.03 : w < 1 ? 0.95 : 1),
    look.page[1] - look.top - 18,
  );
  if (choice.even !== undefined && !look.fixed && !look.hand) look.justify = choice.even;
  if (choice.spaced !== undefined && STYLES[id]) {
    look.apart = choice.spaced ? look.apart || 0.5 : 0;
    look.indent = choice.spaced ? 0 : look.indent || 1.2;
  }
  if (look.apart && look.indent && STYLES[id]) look.indent = 0;
  if (choice.endnotes !== undefined && !look.side && look.notes !== "end")
    look.notes = choice.endnotes ? "end" : "foot";
  if (choice.head === false) look.head = look.head === "none" ? "none" : "folio";
  if (choice.hyphens !== undefined && !look.fixed && !look.nospace) look.hyphens = choice.hyphens;
  if (story.han) {
    // (Chinese: a sign is a square, a paragraph begins two in, nothing is slanted or spaced)
    look.han = true;
    look.size *= 0.97;
    look.lead = Math.max(look.lead * 1.16, 1.5);
    look.indent = look.apart ? 0 : 2;
    look.indentFirst = !look.apart;
    look.leadCaps = false;
    look.initial = 0;
    look.hang = 0.5;
  }
  return look;
}
