import type { Look } from "../types.ts";

/** A dictionary, as the list of the server has it (Folio.Dictionaries). */
export type Dict = {
  id: string;
  /** Its edition */
  v: number;
  /** Its language, the name of that, and what it is explained in */
  code: string;
  name: string;
  to: string;
  label: string;
  title: string;
  author?: string;
  /** How many entries it has */
  n: number;
  /** Bytes: its words, and each of its volumes */
  words: number;
  vols: number[];
  /** What it is written in */
  scripts: string[];
  /** Its commonest little words, and its alphabet */
  often?: string;
  letters?: string;
  look?: Partial<Look>;
  /** The one to begin with for its language */
  first?: number;
};

/** What stands at the head of a dictionary's words: how these are packed, and how its pages are laid out. */
export type Head = {
  signs: string;
  words: number;
  forms: number;
  /** How many blocks of words there are, and of forms */
  blocks: [number, number];
  long: number;
  spell: string;
  /** lead: pages before the entries; from: its first page, counted through all volumes */
  vols: { pages: number; lead: number; from: number }[];
  /** Millimetres: a page, and its letters */
  W: number;
  H: number;
  em: number;
  /** Shares of the width: the inner margin, a column, the gap between the two */
  x: [number, number, number];
  /** Shares of the height: the first line, and from line to line */
  top: number;
  line: number;
  /** Pages where a letter begins, and how many lines lower */
  opens: number[];
  open: number;
};
