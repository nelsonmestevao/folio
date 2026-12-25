import type { ComponentProps } from "react";

import { DRAWN, type IconName } from "@/engine/icons.ts";

/** One of the interface's own drawings (engine/icons.ts). They are part of the code: nothing in them comes from a book. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      dangerouslySetInnerHTML={{ __html: DRAWN[name] }}
    />
  );
}

type IconButtonProps = ComponentProps<"button"> & { icon: IconName; name: string };

/** A button that shows only an icon. Its name is there for a screen reader, and as a mouse's tooltip. */
export function IconButton({ icon, name, children, className = "ib", ...props }: IconButtonProps) {
  return (
    <button type="button" className={className} aria-label={name} title={name} {...props}>
      <Icon name={icon} />
      {children}
    </button>
  );
}
