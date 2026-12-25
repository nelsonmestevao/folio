import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { Library } from "@/components/library";

const root = document.getElementById("app");
if (!root) throw new Error("The page has no #app element to draw in.");

createRoot(root).render(
  <StrictMode>
    <Library />
  </StrictMode>,
);
