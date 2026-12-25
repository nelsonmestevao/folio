import { type KeyboardEvent, type RefObject, useLayoutEffect } from "react";

const CAN_FOCUS =
  "a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex='0']";

/** What the Tab key can reach in there, in its order. (A set of radio buttons counts once: the chosen one.) */
export const reachable = (box: HTMLElement) =>
  [...box.querySelectorAll<HTMLElement>(CAN_FOCUS)].filter(
    (el) => el.tabIndex >= 0 && el.checkVisibility(),
  );

/**
 * While the component is there, the focus is in `box`: at `first`, or at the first thing in it. When it goes, the focus
 * goes back to the element `back`, unless it was somewhere else already, like on the shelf.
 */
export function useFocusInside(
  box: RefObject<HTMLElement | null>,
  back: string,
  first?: RefObject<HTMLElement | null>,
) {
  useLayoutEffect(() => {
    const at = box.current;
    if (!at) return;
    const target = first?.current ?? reachable(at)[0];
    target?.focus({ preventScroll: true });
    return () => {
      if (at.contains(document.activeElement))
        document.getElementById(back)?.focus({ preventScroll: true });
    };
  }, [box, back, first]);
}

/** The first Escape leaves a field, and stays in the box around it. False: the focus is not in a field. */
export function leftField({ target, currentTarget }: KeyboardEvent<HTMLElement>) {
  if (!(target as Element).matches("input, select, textarea")) return false;
  currentTarget.focus({ preventScroll: true });
  return true;
}
