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
