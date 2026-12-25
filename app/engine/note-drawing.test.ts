import { expect, test } from "bun:test";

import { drawTyped } from "./note-drawing.ts";
import { caretLine, colsOf, type TypedNote } from "./typed.ts";

const note: TypedNote = { tool: "type", t: "", w: 0.02, pts: [0.1, 0.2, 0.2, 0.4] };

// Each letter takes ten pixels. Record what the canvas is asked to draw.
function draw(s: TypedNote, selection?: [number, number]) {
  const words: { text: string; font: string; direction: string; x: number }[] = [];
  const boxes: number[][] = [];
  const lines: number[] = [];
  const ctx = {
    font: "",
    direction: "",
    save() {},
    restore() {},
    scale() {},
    strokeText() {},
    translate(_x: number, y: number) {
      lines.push(y);
    },
    measureText(text: string) {
      return { width: text.length * 10 };
    },
    fillText(text: string, x: number) {
      words.push({ text, font: this.font, direction: this.direction, x });
    },
    fillRect(...rect: number[]) {
      boxes.push(rect);
    },
  };
  drawTyped(ctx as unknown as CanvasRenderingContext2D, s, 1000, 1000, selection);
  return { words, boxes, lines };
}

test("the page and caret agree on a wrap and the style after it", () => {
  const first = "x".repeat(colsOf(note));
  const next = first.length + 1;
  const s = { ...note, t: first + " end", bold: "0".repeat(next) + "111" };
  const { words, lines, boxes } = draw(s, [next, next]);
  expect(words.map((w) => w.text)).toEqual([first, "end"]);
  expect(words[0].font).not.toContain("bold");
  expect(words[1].font).toContain("bold");
  expect(lines[1] - lines[0]).toBeCloseTo((caretLine(s, next, 1) - caretLine(s, 0, 1)) * 1000);
  expect(boxes).toHaveLength(1);
  expect(boxes[0][0] + boxes[0][2] / 2).toBe(0);
});

test("a right-to-left selection spans both styles from the right", () => {
  const { words, boxes } = draw({ ...note, t: "שלום", italic: "1100" }, [1, 4]);
  expect(words.map((w) => [w.direction, w.x])).toEqual([
    ["rtl", 0],
    ["rtl", -20],
  ]);
  expect(boxes[0][0]).toBe(-10);
  expect(boxes[0][2]).toBe(-30);
});

test("a folded Post-it draws the tab without its words", () => {
  const { words, boxes } = draw({ ...note, t: "Hidden", fold: true, paper: [255, 240, 130] });
  expect(words).toEqual([]);
  expect(boxes[0][2]).toBeLessThan((note.pts[2] - note.pts[0]) * 1000);
});
