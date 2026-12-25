import { useCallback } from "react";

/** A canvas that the engine has drawn, hung up in an element of ours: a `ref` for it. */
export const useHung = (canvas: HTMLCanvasElement | undefined) =>
  useCallback(
    (at: HTMLElement | null) => at?.replaceChildren(...(canvas ? [canvas] : [])),
    [canvas],
  );
