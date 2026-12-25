import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { Account } from "@/components/account";
import { Folio } from "@/components/folio";

const root = document.getElementById("app");
if (!root) throw new Error("The page has no #app element to draw in.");

createRoot(root).render(
  <StrictMode>
    <Folio />
    <Account />
  </StrictMode>,
);
