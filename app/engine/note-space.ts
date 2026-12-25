// The page image also tells us about illustrations and scans without a text layer.
// Keep only the runs of print, in page coordinates, while the page is in memory.
import { clamp } from "./anim.ts";
import {
  type Box,
  boxOf,
  colsOf,
  heightOf,
  LEAD,
  lineWidth,
  settled,
  SIZE,
  type TypedNote,
  wholePage,
  withWords,
} from "./typed.ts";

const GAP = 0.005;
const COLUMNS = 160;

export function printedAreas(page: HTMLCanvasElement): Box[] {
  const small = document.createElement("canvas");
  const width = (small.width = COLUMNS);
  const height = (small.height = Math.min(
    480,
    Math.max(1, Math.round((width * page.height) / page.width)),
  ));
  const ctx = small.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(page, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height).data;
  const areas: Box[] = [];
  for (let y = 0; y < height; y++) {
    let first = -1,
      last = -1;
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x);
      if (Math.min(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) < 212) {
        if (first < 0) first = x;
        last = x;
      }
      // Bridge spaces within a word but keep the white between columns.
      if (first >= 0 && (x - last >= 4 || x === width - 1)) {
        areas.push({
          x0: first / width,
          x1: (last + 1) / width,
          y0: y / height,
          y1: (y + 1) / height,
        });
        first = -1;
      }
    }
  }
  return areas;
}

/** Find a free line at the pointer, then see how far the words can grow above and below it. */
export function whiteAt(
  areas: Box[],
  u: number,
  v: number,
  aspect: number,
  w = SIZE.margin,
  maxWidth?: number,
): Box | null {
  const room = wholePage(aspect);
  const gap = GAP;
  const line = LEAD * w * aspect;
  const y = Math.max(room.y0 + line / 2, Math.min(v, room.y1 - line / 2));
  for (const a of areas) {
    if (a.y1 + gap * aspect <= y - line / 2 || a.y0 - gap * aspect >= y + line / 2) continue;
    if (a.x1 <= u) room.x0 = Math.max(room.x0, a.x1 + gap);
    else if (a.x0 >= u) room.x1 = Math.min(room.x1, a.x0 - gap);
    else return null;
  }
  // Start close to the pointer, keeping enough space for a short word near the edge.
  const min = Math.min(w * 4, room.x1 - room.x0);
  const left = maxWidth === undefined ? clamp(u, room.x0, room.x1 - min) : Math.max(u, room.x0);
  if (room.x1 - left < w * 1.25) return null;
  const right = Math.min(left + (maxWidth ?? 1), room.x1);
  for (const a of areas) {
    if (a.x1 + gap <= left || a.x0 - gap >= right) continue;
    if (a.y1 <= y) room.y0 = Math.max(room.y0, a.y1 + gap * aspect);
    else if (a.y0 >= y) room.y1 = Math.min(room.y1, a.y0 - gap * aspect);
  }
  if (room.y1 - room.y0 < line) return null;
  return { ...room, x0: left, x1: right };
}

/** Use the space ahead of the caret without reserving the rest of the line. */
export function writeOnPage(areas: Box[] | null, s: TypedNote, text: string, aspect: number) {
  const box = boxOf(s, aspect);
  if (!areas) return withWords(s, text, box, aspect);
  const y = box.y0 + (LEAD * s.w * aspect) / 2;
  const room = whiteAt(areas, box.x0, y, aspect, s.w, lineWidth(text, s.w));
  if (!room) return withWords(s, text, box, aspect);
  const result = withWords(s, text, room, aspect);
  // A wider first line can run above print that leaves no room for the next one.
  if (!result.full || room.x1 <= box.x1) return result;
  const narrow = whiteAt(areas, box.x0, y, aspect, s.w, box.x1 - box.x0);
  const wrapped = withWords(s, text, narrow ?? box, aspect);
  return wrapped.note.t.length > result.note.t.length ? wrapped : result;
}

/** Sweep down the print. Each column remembers the last ink above it.
 * When a gap ends, try the rectangles running up to those heights. */
function blankSpaces(areas: Box[], aspect: number, visit: (room: Box) => void) {
  const page = wholePage(aspect);
  const tops = new Float64Array(COLUMNS).fill(page.y0);
  const lines = [...areas].sort((a, b) => a.y0 - b.y0);
  const stack: number[] = [];
  let i = 0;
  while (true) {
    const bottom = i < lines.length ? Math.min(page.y1, lines[i].y0 - GAP * aspect) : page.y1;
    stack.length = 0;
    for (let x = 0; x <= COLUMNS; x++) {
      const top = x === COLUMNS ? Infinity : tops[x];
      while (stack.length && tops[stack.at(-1)!] < top) {
        const y0 = tops[stack.pop()!];
        if (y0 >= bottom || (stack.length && tops[stack.at(-1)!] === y0)) continue;
        const left = (stack.at(-1) ?? -1) + 1;
        visit({
          x0: Math.max(page.x0, left / COLUMNS),
          x1: Math.min(page.x1, x / COLUMNS),
          y0,
          y1: bottom,
        });
      }
      stack.push(x);
    }
    if (bottom === page.y1) break;
    const start = lines[i].y0;
    do {
      const a = lines[i++];
      const end = Math.min(COLUMNS, Math.ceil((a.x1 + GAP) * COLUMNS));
      for (let x = Math.max(0, Math.floor((a.x0 - GAP) * COLUMNS)); x < end; x++)
        tops[x] = Math.max(tops[x], a.y1 + GAP * aspect);
    } while (i < lines.length && lines[i].y0 === start);
  }
}

/** The closest place that takes every word. Unwrap lines as space opens up. */
export function fitNote(areas: Box[], s: TypedNote, aspect: number): TypedNote | null {
  const [u, v, right] = s.pts;
  const min = Math.min(right - u, 4 * s.w);
  const width = Math.max(right - u, lineWidth(s.t, s.w));
  const heights = new Map<number, number>();
  let best: TypedNote | null = null;
  let distance = Infinity;
  function tryRoom(room: Box) {
    const span = room.x1 - room.x0;
    if (span < min || room.y1 - room.y0 < s.w * aspect) return;
    if (room.y0 > v + distance * aspect || room.y1 < v - distance * aspect) return;
    const near = clamp(u, room.x0, room.x1 - min);
    const available = room.x1 - near;
    for (const w of [Math.min(width, available), Math.min(width, span)]) {
      const x = clamp(u, room.x0, room.x1 - w);
      if (Math.abs(x - u) > distance) continue;
      const pts = [x, v, x + w, v].map((n) => Math.round(n * 10000) / 10000);
      const moved = { ...s, pts };
      const key = colsOf(moved);
      let h = heights.get(key);
      if (h === undefined) {
        h = heightOf(moved, aspect);
        heights.set(key, h);
      }
      if (h > room.y1 - room.y0) continue;
      const y = clamp(v, room.y0, room.y1 - h);
      const d = Math.hypot(x - u, (y - v) / aspect);
      if (d > distance || (d === distance && best && w <= best.pts[2] - best.pts[0])) continue;
      best = settled(moved, room, aspect);
      distance = d;
      if (d === 0) break;
    }
  }
  const here = whiteAt(areas, u, v + (LEAD * s.w * aspect) / 2, aspect, s.w);
  if (here) tryRoom(here);
  if (distance > 0.0001) blankSpaces(areas, aspect, tryRoom);
  return best;
}
