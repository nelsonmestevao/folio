import { type RefObject, useLayoutEffect } from "react";

import { type Spots, spots } from "@/engine/events.ts";
import type { ScreenBox } from "@/engine/place.ts";

/**
 * An element that goes along with something on the page. `move` puts it there, at once and then whenever that has moved:
 * while a page is dragged that is each frame, so React is left out of it. `shows`: what is in it, when that can change its
 * size.
 */
export function useSpot(
  ref: RefObject<HTMLElement | null>,
  key: keyof Spots,
  move: (el: HTMLElement, box: ScreenBox) => void,
  shows?: string,
) {
  useLayoutEffect(() => {
    const follow = () => {
      const box = spots.get()[key];
      if (ref.current && box) move(ref.current, box);
    };
    follow();
    return spots.subscribe(follow);
  }, [ref, key, move, shows]);
}
