import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { Folio } from "@/components/folio";
import { Interface } from "@/components/interface";
import { TopBar } from "@/components/top-bar";
import { queryClient } from "@/lib/query-client";

const root = document.getElementById("app");
if (!root) throw new Error("The page has no #app element to draw in.");

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <TopBar />
      <Interface />
      <Folio />
    </QueryClientProvider>
  </StrictMode>,
);
