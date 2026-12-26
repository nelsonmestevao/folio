import { useSyncExternalStore } from "react";

import { useEngine } from "@/hooks/use-engine";

export const narrow = matchMedia("(max-width: 640px)");

function subscribe(change: () => void) {
  narrow.addEventListener("change", change);
  return () => narrow.removeEventListener("change", change);
}

/** Is the window as narrow as a phone's? */
export const useNarrow = () => useSyncExternalStore(subscribe, () => narrow.matches);

/** On the shelf only, a narrow window has a second bar at the foot of the screen. */
export function usePhoneShelf() {
  const shelf = useEngine((s) => s.mode === "shelf");
  const phone = useNarrow();
  return shelf && phone;
}
