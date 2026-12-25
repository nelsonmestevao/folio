import { useMemo, useSyncExternalStore } from "react";

import { type EngineState, engineState, remember } from "@/engine/events.ts";

/**
 * A part of what the engine says. The component draws again only when that part is another: compared by what is in it, so
 * `select` may put a few things together in a new object.
 */
export function useEngine<T>(select: (state: EngineState) => T): T {
  const get = useMemo(() => remember(engineState.get, select), [select]);
  return useSyncExternalStore(engineState.subscribe, get);
}
