import { focusManager, QueryClient } from "@tanstack/react-query";

import { retry } from "./queries";

// (It listens only for a tab that comes into view. Coming back from another window is coming back too.)
focusManager.setEventListener((told) => {
  const back = () => told();
  addEventListener("visibilitychange", back);
  addEventListener("focus", back);
  return () => {
    removeEventListener("visibilitychange", back);
    removeEventListener("focus", back);
  };
});

/** One for the whole page: React and the engine share it. */
export const queryClient = new QueryClient({
  defaultOptions: {
    // (always: the browser may think that it is offline while the server is on the same computer, and a request that
    // waits for a network never says that it failed. What has to survive a lost connection waits in the outbox.)
    queries: { retry, networkMode: "always" },
    mutations: { networkMode: "always", retry: false },
  },
});
