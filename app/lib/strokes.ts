/**
 * A stroke, as app/engine/ink.ts makes it and the server takes it. The generated
 * client only knows that `strokes` is some JSON: `mark.strokes as Stroke[]`.
 */
export type Stroke = {
  tool: "pen" | "pencil" | "pink" | "yellow";
  /** u, v, u, v, … across and down the page, from 0 to 1 */
  pts: number[];
  /** The width, as a part of the page's */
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
  /** The words under a highlighter */
  t?: string;
};
