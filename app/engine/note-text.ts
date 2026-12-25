// The words and styles of a note. The editor counts UTF-16 units, but a line
// break or a change of style must keep each grapheme whole.
import type { TypedNote } from "./typed.ts";
import type { Stroke } from "./types.ts";

/** What can be typed: no signs that nobody sees, and only so many. */
const plain = (text: string) =>
  text
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "  ")
    // eslint-disable-next-line no-control-regex -- these are the ones that go
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\ufeff]/g, "");

const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u;
const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const cells = (letter: string) => (WIDE.test(letter) ? 2 : 1);

export function lettersOf(text: string) {
  return [...letters.segment(plain(text))].map((x) => x.segment);
}

/** Width in cells before automatic wrapping. */
export function longestLine(text: string) {
  let longest = 0,
    used = 0;
  for (const { segment } of letters.segment(plain(text))) {
    if (segment === "\n") used = 0;
    else used += cells(segment);
    longest = Math.max(longest, used);
  }
  return longest;
}

/** Keep the offsets used by the text field, including spaces lost at a line break. */
export function rowsOf(text: string, cols: number) {
  const out: { text: string; start: number }[] = [];
  let start = 0;
  for (const paragraph of text.split("\n")) {
    let line = "";
    let n = 0;
    const finish = () => {
      out.push({ text: line, start });
      start += line.length;
      line = "";
      n = 0;
    };
    for (const word of paragraph.match(/\s+|\S+/gu) ?? []) {
      const all = [...letters.segment(word)].map((x) => x.segment);
      const wide = all.reduce((sum, x) => sum + cells(x), 0);
      if (n + wide <= cols) {
        line += word;
        n += wide;
        continue;
      }
      if (n && !word.trim()) {
        finish();
        start += word.length;
        continue;
      }
      if (n && wide <= cols) finish();
      for (const x of all) {
        if (n && n + cells(x) > cols) finish();
        line += x;
        n += cells(x);
      }
    }
    // A space that wrapped just before a manual break already ended the line.
    if (line || !paragraph || start === text.length) finish();
    start++;
  }
  return out;
}

/** The words in lines of at most `cols` letters. A word that is longer is broken. */
export function linesOf(text: string, cols: number): string[] {
  return rowsOf(text, cols).map((row) => row.text.trimEnd());
}

const STYLES = ["bold", "italic", "under"] as const;
export type NoteStyle = (typeof STYLES)[number];
export type Emphasis = Pick<Stroke, NoteStyle>;

/** No selection means the whole note, including words typed later. */
export function hasStyle(mask: true | string | undefined, start: number, end: number) {
  return (
    mask === true ||
    (start < end &&
      typeof mask === "string" &&
      mask.length >= end &&
      !mask.slice(start, end).includes("0"))
  );
}

export function toggleStyle(s: TypedNote, style: NoteStyle, start: number, end: number): TypedNote {
  const { [style]: current, ...plain } = s;
  if (start === end) return current === true ? plain : { ...s, [style]: true };
  const mask = current === true ? "1".repeat(s.t.length) : (current ?? "").padEnd(s.t.length, "0");
  const mark = hasStyle(current, start, end) ? "0" : "1";
  const next = mask.slice(0, start) + mark.repeat(end - start) + mask.slice(end);
  return next.includes("1") ? { ...s, [style]: next } : plain;
}

/** Keep a selection's styles as words are inserted or removed. */
export function edited(s: TypedNote, t: string): TypedNote {
  const note = { ...s, t };
  if (t === s.t || !STYLES.some((key) => typeof s[key] === "string")) return note;
  let start = 0,
    oldEnd = s.t.length,
    end = t.length;
  while (start < oldEnd && start < end && s.t[start] === t[start]) start++;
  while (oldEnd > start && end > start && s.t[oldEnd - 1] === t[end - 1]) {
    oldEnd--;
    end--;
  }
  for (const key of STYLES) {
    const mask = s[key];
    if (typeof mask !== "string") continue;
    const mark = mask[start] === "1" && (oldEnd > start || mask[start - 1] === "1") ? "1" : "0";
    const next = mask.slice(0, start) + mark.repeat(end - start) + mask.slice(oldEnd);
    if (next.includes("1")) note[key] = next;
    else delete note[key];
  }
  return note;
}

/** The editor, page and PDF all split words where their styles change. */
export function runsOf(s: Emphasis, text: string, offset = 0) {
  const at = (i: number) => ({
    bold: s.bold === true || s.bold?.[offset + i] === "1",
    italic: s.italic === true || s.italic?.[offset + i] === "1",
    under: s.under === true || s.under?.[offset + i] === "1",
  });
  const runs = [];
  let from = 0,
    style = at(0);
  if (STYLES.some((key) => typeof s[key] === "string")) {
    for (const { index } of letters.segment(text)) {
      const next = at(index);
      if (next.bold === style.bold && next.italic === style.italic && next.under === style.under)
        continue;
      runs.push({ ...style, text: text.slice(from, index) });
      from = index;
      style = next;
    }
  }
  runs.push({ ...style, text: text.slice(from) });
  return runs;
}
