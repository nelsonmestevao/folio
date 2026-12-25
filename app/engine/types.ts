// What the engine's modules hand to one another: a book, how it is bound, how it was typeset, and what is marked in it.

import type { IUniform, ShaderMaterial } from "three";

import type { Stroke } from "../lib/strokes.ts";

export type { Stroke };

/** What is drawn in a book: page → its strokes. */
export type Marks = Map<number, Stroke[]>;

export type Rgb = [number, number, number];

/**
 * A material with a shader of its own that says which uniforms it has (three.js takes any name for one).
 * It is made with those very uniforms, checked by `satisfies` or by their type, so calling the new material a Shader is safe.
 */
export interface Shader<U extends Record<string, IUniform>> extends ShaderMaterial {
  uniforms: U;
}

/** How a book is bound (`chooseLook` in textures.ts). Its colours are hex colours. */
export type Look = {
  cloth: string;
  ink: string;
  accent: string;
  spineStyle?: "serif" | "mono" | "sans";
  /** The version of the lettering */
  type?: number;
  motif?: "rings" | "grid" | "waves" | "stack" | "orbit";
  /** Is page 1 on the outside of the board, or is the board cloth with a stamped title? */
  coverMode: "image" | "cloth";
  material?: "cloth" | "leather";
};

/** A line of a book's contents. One that leads nowhere has no page. */
export type Outline = { title: string; page: number | null; depth: number };

/** What the reader chose for a typeset book. What is missing is as the style has it. */
export type TextChoice = {
  /** One of STYLES or CURIOS (type/styles.ts) */
  style?: string;
  /** One of TYPES */
  type?: string;
  /** Steps on a slider: see STEPS and START */
  size?: number;
  lead?: number;
  wide?: number;
  /** Only look like the old manner, and be easy to read */
  easy?: boolean;
  /** Lines all of one length */
  even?: boolean;
  /** Space between paragraphs instead of an indent */
  spaced?: boolean;
  endnotes?: boolean;
  /** The title at the head of the pages */
  head?: boolean;
  hyphens?: boolean;
};

/** What a book is printed on (paper.ts). */
export type PaperChoice = {
  type: string;
  /** g/m² */
  gsm?: number;
  /** 2: saved since two papers became heavier for their thickness (paper.ts, WAS) */
  v?: number;
  surface?: number;
  sheen?: number;
  shade?: number;
  age?: number;
  wear?: number;
};

/** What a text says about itself, and which styles are for it. */
export type TextAbout = {
  kind: "epub" | "txt";
  title: string;
  subtitle: string;
  author: string;
  /** 0: not known */
  year: number;
  lang: string;
  /** The curiosities that suit it */
  suits: string[];
  /** The style that becomes it best */
  best: string;
  /** How many notes it has */
  notes: number;
};

/** A place in a text: which block, and how many of the block's letters and figures come before it. */
export type Place = [block: number, letter: number];

/** How a book was made from a text or an EPUB. */
export type BookSource = Partial<TextAbout> & {
  style: string;
  choice?: TextChoice;
  /** How many pages come before the text begins */
  front?: number;
  sheet?: PaperChoice;
  /** spread → the word it was first at (textbook.ts, `carry`) */
  at?: Record<number, Place>;
};

/** Where the lines of a typeset book went (type/worker.ts, `mapOf`). */
export type PlaceMap = {
  /** For each page the place it begins with: block, letter */
  places: Float32Array;
  /** For each page its lines, five numbers each: block, letter, left, right, base line */
  lines: Float32Array[];
};

/** A picture as it was found: its bytes, and what they are. */
export type PictureFile = { bytes: Uint8Array<ArrayBuffer>; type: string };

/** What the typesetter hands back. */
export type Made = {
  /** The PDF's bytes */
  pdf: Uint8Array<ArrayBuffer>;
  pages: number;
  front: number;
  rtl: boolean;
  style: string;
  sheet: PaperChoice | null;
  /** These two are missing when only the first pages were set */
  map?: PlaceMap;
  about?: TextAbout;
  cover?: PictureFile;
};

/** What a book was made from, as it is kept. */
export type MadeFrom = { src: Blob; srcName: string; map: PlaceMap };

/**
 * A run of page numbers: from which page on, and how many pages the PDF is ahead of the printed number (null: these pages
 * have none).
 */
export type NumberRun = [from: number, ahead: number | null];

/** All that is known of a book. Places in it (`spread`) count the leaves on the left: see leaves.ts. */
export type BookMeta = {
  id: string;
  title: string;
  author: string;
  pages: number;
  /** A page's width over its height */
  aspect: number;
  /** In points, like a PDF's */
  pageW?: number;
  pageH?: number;
  /** In bytes */
  size: number;
  fileName: string;
  /** What is in the file, to know it again */
  fingerprint?: string;
  addedAt: number;
  /** 0: never */
  openedAt: number;
  look: Look;
  outline?: Outline[];
  /** You added it: you may change its title, or take it away */
  canEdit?: boolean;
  /** How many of its pages carry marks of yours on the server, and how many bookmarks there are */
  markedPages?: number;
  bookmarkCount?: number;

  // where you are
  spread: number;
  /** One page at a time: the left one (0) or the right one (1) */
  side?: number;
  /** Zoomed in: the spot, and how much of the page is seen */
  near?: { page: number; u: number; v: number; cm: number };
  bookmarks?: number[];
  flagNames?: Record<number, string>;
  /** How many leaves have been turned */
  turns?: number;
  /** Which leaves were turned by hand: a bit for each, in base64 */
  handled?: string;

  // which page lies on which leaf (leaves.ts), and what it is called (text.ts)
  from?: number;
  cut?: number;
  rtl?: boolean;
  nums?: { v?: number; runs?: NumberRun[]; labels?: string[] };
  own?: NumberRun[];

  // measured
  /** Which version of cover.ts judged the cover */
  coverV?: number;
  pageTone?: string | null;
  toneV?: number;
  /** The inner margin, as a share of the page's width */
  inner?: number;

  // on the shelf
  shelf?: string | null;
  shelfName?: string | null;
  section?: string | null;
  order?: number;
  paper?: PaperChoice;

  /** Only for a book made here */
  text?: BookSource;
};
