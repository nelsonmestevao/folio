import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { Account } from "@/components/account";
import { Folio } from "@/components/folio";
import { queryClient } from "@/lib/query-client";

const root = document.getElementById("app");
if (!root) throw new Error("The page has no #app element to draw in.");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <Folio />
      <Account />
    </QueryClientProvider>
  </StrictMode>,
);
