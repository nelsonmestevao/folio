// Where a popover stands: beside the button it belongs to.

import { clamp } from "./anim.ts";

type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom" | "width">;
export type Spot = { left: number; top?: number; bottom?: number };

const EDGE = 10; // px: this far from the edge of the screen

/** Under a button in the bar; over one in the tray, whose upper edge is `tray`. In pixels from the window's edges. */
export function placeBeside(
  button: Box,
  width: number,
  screen: { width: number; height: number },
  tray = button.top,
  gap = EDGE,
): Spot {
  const under = button.top < screen.height / 2;
  const x = !under
    ? button.left + button.width / 2 - width / 2
    : button.left < screen.width / 2
      ? button.left - 4
      : button.right - width + 4;
  const left = Math.round(clamp(x, EDGE, Math.max(EDGE, screen.width - width - EDGE)));
  return under
    ? { left, top: Math.round(button.bottom + 9) }
    : { left, bottom: Math.round(screen.height - tray + gap) };
}

/** A place on the screen, in pixels: left, right, top, bottom. */
export type ScreenBox = { l: number; r: number; t: number; b: number };
type Size = { width: number; height: number };

/** Over what is picked up, or under it where there is no room. */
export function placeOver(box: ScreenBox, { width, height }: Size, screen: Size) {
  const over = box.t - height - 22;
  const under = box.b + 26;
  const highest = clamp(over, 8, screen.height - height - 8);
  const top = over > 8 ? over : under + height < screen.height - 8 ? under : highest;
  const left = clamp((box.l + box.r) / 2 - width / 2, 8, screen.width - width - 8);
  return { left: Math.round(left), top: Math.round(top) };
}

/** On a phone: low, where a thumb reaches it, just over `floor` (the tray's upper edge). Never over what it belongs to. */
export function placeLow(box: ScreenBox, size: Size, screen: Size, floor: number) {
  const top = floor - size.height - 12;
  if (box.b + 26 > top && box.t < floor) return placeOver(box, size, screen);
  return { left: Math.round((screen.width - size.width) / 2), top: Math.round(top) };
}

/** Beside a note, on the side that has more room; over or under it where neither has enough. */
export function placeNear(box: ScreenBox, size: Size, screen: Size) {
  const { width, height } = size;
  const [left, right] = [box.l - 14 - width, box.r + 14];
  const beside =
    right + width < screen.width - 8 && (left < 8 || screen.width - box.r >= box.l) ? right : left;
  if (beside < 8) return placeOver(box, size, screen);
  const top = clamp((box.t + box.b) / 2 - height / 2, 8, Math.max(8, screen.height - height - 8));
  return { left: Math.round(beside), top: Math.round(top) };
}

/** Beside a flag: to its right, or to its left near the edge of the screen. */
export function placeAside(box: ScreenBox, { width }: Size, screen: Size) {
  const fits = box.r + 10 + width < screen.width - 8;
  return {
    left: Math.round(fits ? box.r + 10 : box.l - 10 - width),
    top: Math.round(clamp(box.t - 4, 8, screen.height - 60)),
  };
}
