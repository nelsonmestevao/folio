import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import { meQuery } from "@/lib/queries";

/**
 * Who is signed in. asking: the first answer is on its way; unknown: the server does not say, which is not the same as
 * nobody. It is asked again when the network is back, when you come back to the page, and every few seconds (store.ts).
 */
export function useAccount() {
  const { data: person, error, errorUpdateCount, isFetching, refetch } = useQuery(meQuery);

  useEffect(() => {
    if (error) console.error("Could not ask who is signed in.", error);
  }, [error]);

  if (person) return { state: "in", person } as const;
  if (person === null) return { state: "out" } as const;
  if (!errorUpdateCount) return { state: "asking" } as const;
  return { state: "unknown", asking: isFetching, ask: () => void refetch() } as const;
}
