// What a book is once it has been read, whatever file it came from (txt.ts, md.ts, epub.ts), and what the compositor sets.

import type { Element } from "./markup.ts";
import type { Picture } from "./pdf.ts";

type Keys<U> = U extends unknown ? keyof U : never;
/** The members of U, each of which also says that it has nothing of what only the others have: so it can be asked for. */
export type Either<U, K extends PropertyKey = Keys<U>> = U extends unknown
  ? U & { [P in Exclude<K, keyof U>]?: undefined }
  : never;

/** Letters that look alike. */
type WordsOf = {
  t: string;
  /** How they look: I, B, SC … (faces.ts), added up */
  s: number;
  /** Their language, if it isn't the book's */
  l?: string;
  /** A section's number, beside the text */
  sec?: 1;
  /** A letter that is a picture: its key */
  im?: string;
  node?: Element;
};
/** The call for a note; was: what stood there. */
type NoteCall = { n: string; was?: string; s?: number };
type LineEnd = { br: 1 };
/** A picture on its way to a block of its own */
type Drawn = { img: Element };
export type Run = Either<WordsOf | NoteCall | LineEnd | Drawn>;
export type Words = Extract<Run, { t: string }>;

/** A line of a book's own contents (epub.ts), and what it leads to. */
export type Listed = { title: string; depth: number; node: Element };

type ParaOf = {
  k: "p";
  runs: Run[];
  cls?: "quote" | "verse" | "item" | "small";
  /** How far it is set in, in steps */
  in?: number;
  align?: "center" | "right";
  /** Space above it */
  gap?: boolean;
  /** Without an indent */
  flat?: 1;
  /** The verse's count, beside it */
  no?: string;
  /** Goes on after a picture */
  on?: 1;
  /** Someone in a play says it (nothing sets this yet) */
  says?: 1;
  /** The line as it was typed (only while Markdown is read) */
  raw?: string;
};
type HeadOf = {
  k: "h";
  runs: Run[];
  /** 0: a chapter's; else its rank inside one */
  lvl?: number;
  /** How deep it stands in the contents, 0 the highest */
  depth?: number | null;
  /** Begins a page */
  open?: boolean;
  /** Belongs to the heading before it */
  join?: boolean;
  /** The book's own contents name it: so (title), there (of) */
  toc?: boolean;
  title?: string;
  of?: Listed | null;
  /** Not a heading: who speaks */
  speaker?: 1;
  /** Isn't in the contents */
  quiet?: boolean;
  /** What it was in its file: the number of its tag, of its #, and a guess (txt.ts) */
  tag?: number;
  level?: number;
  lvl0?: number;
  one?: string;
};
export type Cell = { runs: Run[]; head?: boolean };
type RuleOf = { k: "hr" };
type PictureOf = {
  k: "img";
  key: string;
  alt?: string;
  cap?: Run[];
  /** To be printed a little smaller (nothing sets this yet) */
  small?: 1;
  /** Only as large as a letter */
  letter?: 1;
};
type TableOf = { k: "table"; rows: Cell[][]; /** Without rules */ bare?: boolean };

export type Block = Either<ParaOf | HeadOf | RuleOf | PictureOf | TableOf>;
export type Para = Extract<Block, { k: "p" }>;
export type Head = Extract<Block, { k: "h" }>;
/** Where a block could be and is none */
export type NoBlock = { [P in Keys<Block>]?: undefined };

export type Story = {
  title: string;
  subtitle?: string;
  author: string;
  lang: string;
  /** 0 or '': not known */
  year: number | "";
  publisher?: string;
  /** Where it came out, and a shorter name for it (nothing sets these yet) */
  place?: string;
  short?: string;
  blocks: Block[];
  notes: Map<string, Para[]>;
  images: Map<string, Picture>;
  /** Who else made it: translators, editors */
  others: string[];
  /** Who may use it */
  rights: string[];
  /** Greek letters' share of all */
  greek?: number;
  /** Is it Chinese? */
  han?: boolean;
  kind?: "epub" | "txt";
  cover?: { href: string; type: string; bytes: Uint8Array<ArrayBuffer> | null } | null;
  /** Pictures as small as letters */
  tiny?: Set<string>;
  gutenberg?: boolean;
  /** The file says itself what it is called; that it has no author */
  told?: boolean;
  nobody?: boolean;
  kindOf?: "verse" | "prose";
};
