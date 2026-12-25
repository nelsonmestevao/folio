// The page image also tells us about illustrations and scans without a text layer.
// Keep only the runs of print, in page coordinates, while the page is in memory.
import { type Box, SIZE, wholePage } from "./typed.ts";

export function printedAreas(page: HTMLCanvasElement): Box[] {
  const small = document.createElement("canvas");
  const width = (small.width = 160);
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
  width?: number,
): Box | null {
  const room = wholePage(aspect);
  const gap = 0.005;
  const line = 1.28 * w * aspect;
  const y = Math.max(room.y0 + line / 2, Math.min(v, room.y1 - line / 2));
  for (const a of areas) {
    if (a.y1 + gap * aspect <= y - line / 2 || a.y0 - gap * aspect >= y + line / 2) continue;
    if (a.x1 <= u) room.x0 = Math.max(room.x0, a.x1 + gap);
    else if (a.x0 >= u) room.x1 = Math.min(room.x1, a.x0 - gap);
    else return null;
  }
  // Start close to the pointer, keeping enough space for a short word near the edge.
  const min = Math.min(w * 4, room.x1 - room.x0);
  if (min < w * 1.25 || (width && width > room.x1 - room.x0 + 0.0002)) return null;
  const span = width ?? Math.min(0.52, room.x1 - room.x0);
  const left = Math.max(room.x0, Math.min(u, room.x1 - (width ?? min)));
  const right = Math.min(left + span, room.x1);
  for (const a of areas) {
    if (a.x1 + gap <= left || a.x0 - gap >= right) continue;
    if (a.y1 <= y) room.y0 = Math.max(room.y0, a.y1 + gap * aspect);
    else if (a.y0 >= y) room.y1 = Math.min(room.y1, a.y0 - gap * aspect);
  }
  if (room.y1 - room.y0 < line) return null;
  return { ...room, x0: left, x1: right };
}
