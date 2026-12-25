import { type KeyboardEvent, type RefObject, useEffectEvent, useLayoutEffect } from "react";

import { TYPED } from "@/engine/keys.ts";

const CAN_FOCUS =
  "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex='0']";

/** What the Tab key can reach in there, in its order. (A set of radio buttons counts once: the chosen one.) */
export const reachable = (box: HTMLElement) =>
  [...box.querySelectorAll<HTMLElement>(CAN_FOCUS)].filter(
    (el) => el.tabIndex >= 0 && el.checkVisibility(),
  );

/**
 * While the component is there, the focus is in `box`: at the first thing in it, or on the box itself (`onBox`). When it
 * goes, the focus goes back to what had it before (`toBefore`), like the button that opened it, while that is there and
 * can take it; else to the element `back`. Unless it was somewhere else already, like on the shelf.
 */
export function useFocusInside(
  box: RefObject<HTMLElement | null>,
  back: string,
  { onBox = false, toBefore = false } = {},
) {
  // The button may move into More on rotation. Changing it should not restart focus in the panel.
  const fallback = useEffectEvent(
    () => document.getElementById(back) ?? document.getElementById("now-btn"),
  );
  useLayoutEffect(() => {
    const at = box.current;
    if (!at) return;
    const before = document.activeElement;
    const target = onBox ? at : reachable(at)[0];
    target?.focus({ preventScroll: true });
    return () => {
      if (!at.contains(document.activeElement)) return;
      if (toBefore && before instanceof HTMLElement) before.focus({ preventScroll: true });
      // (what is gone, or is off, does not take it)
      if (!at.contains(document.activeElement)) return;
      fallback()?.focus({ preventScroll: true });
    };
  }, [box, onBox, toBefore]);
}

/** The panel or the menu around it takes the focus: what had it is done with, or is about to go. */
export function leave(from: Element) {
  from.closest<HTMLElement>(".panel, .pop")?.focus({ preventScroll: true });
}

/** Enter, but not the one that ends a word in Japanese or Chinese. */
export const enterPressed = ({ key, nativeEvent }: KeyboardEvent) =>
  key === "Enter" && !nativeEvent.isComposing;

/** The first Escape leaves a field, and stays in the box around it. False: the focus is not in a field. */
export function leftField({ target, currentTarget }: KeyboardEvent<HTMLElement>) {
  if (!(target as Element).matches(TYPED)) return false;
  currentTarget.focus({ preventScroll: true });
  return true;
}
