// Whether two screenshots look the same. shoot.ts decodes them; this module has no
// versioned imports, so `bun test` can load it.

// Chrome may draw a few pixels of the same page one or two levels apart from one take to
// the next. Differences that small, on that few pixels, are noise. A real change differs
// by more levels (out of 255), or, like a white background turning gray-50, on many more
// pixels.
const NOISE_LEVELS = 8;
const NOISE_PIXELS = 500;

/** A decoded image: four bytes a pixel, red, green, blue and alpha. */
export type Pixels = { width: number; height: number; data: Uint8Array };

/** Whether two images look the same, apart from Chrome's noise. */
export function samePixels(left: Pixels, right: Pixels): boolean {
  if (left.width !== right.width || left.height !== right.height) return false;
  const [l, r] = [left.data, right.data];
  let differing = 0;
  for (let i = 0; i < l.length; i += 4) {
    const level = Math.max(Math.abs(l[i] - r[i]), Math.abs(l[i + 1] - r[i + 1]), Math.abs(l[i + 2] - r[i + 2]));
    if (level > NOISE_LEVELS || (level > 0 && ++differing > NOISE_PIXELS)) return false;
  }
  return true;
}
