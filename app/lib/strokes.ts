/**
 * A stroke, as app/engine/ink.ts makes it and the server takes it. The generated
 * client only knows that `strokes` is some JSON: `mark.strokes as Stroke[]`.
 */
export type Stroke = {
  /**
   * "type": a typed or handwritten note, on the page itself or on a post-it (app/engine/typed.ts).
   * "under": a line under words, without a note. Once it gets one, the note's `anchor` is the line.
   */
  tool: "pen" | "pencil" | "pink" | "yellow" | "type" | "under";
  /** u, v, u, v, … across and down the page, from 0 to 1. Of a typed note or a line: two corners of its box. */
  pts: number[];
  /** The width, as a part of the page's. Of a typed note: how large its letters are. */
  w: number;
  c?: [number, number, number];
  a?: number;
  tip?: "round" | "chisel" | "across";
  /** For each point, how much wider or narrower the stroke is */
  wf?: number[];
  /** A pencil's: for each point, how much of the paper it covers */
  gf?: number[];
  /** A pencil's lead */
  g?: "2H" | "HB" | "2B" | "4B";
  /** The words under a highlighter, or those of a typed note */
  t?: string;
  /** Of a typed note: the post-it's colour. Without one it stands on the page itself. */
  paper?: [number, number, number];
  /** … and it is folded away to a tab */
  fold?: boolean;
  /** A handwritten note. Older notes use the typewriter. */
  hand?: boolean;
  /** Each style applies to all words, or to the UTF-16 units marked with a 1. */
  bold?: true | string;
  italic?: true | string;
  under?: true | string;
  /** Selected lines. A new layout can carry some of them onto later pages. */
  anchor?: [
    pageOffset: number,
    left: number,
    top: number,
    right: number,
    bottom: number,
    down: boolean,
  ][];
  /** Older post-its remember where they were typed. */
  origin?: [number, number, number, number];
};
