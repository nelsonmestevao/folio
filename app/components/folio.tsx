import { useEffect, useRef } from "react";

import { mount } from "@/engine/mount.ts";

/** The room, with the shelf and the reader. The engine draws everything in this element, and React leaves it alone. */
export function Folio() {
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (root.current) mount(root.current);
  }, []);

  return <div ref={root} />;
}
