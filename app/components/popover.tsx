import { type KeyboardEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";

import { act } from "@/engine/events.ts";
import { placeBeside, type Spot } from "@/engine/place.ts";
import { leftField, reachable, useFocusInside } from "@/hooks/use-focus-inside";

type PopoverProps = {
  id: string;
  /** The id of the button that it belongs to: it stands beside it, and the focus goes back there */
  by: string;
  label: string;
  /** menu: a list of things to do, to go through with the arrow keys */
  role?: "menu" | "dialog";
  children: ReactNode;
};

/**
 * What opens from a button in the bar. The engine says which one is open, and closes it on a tap beside it. It also leaves
 * the keys alone while the focus is in here (engine/keys.ts).
 */
export function Popover({ id, by, label, role = "dialog", children }: PopoverProps) {
  const box = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<Spot>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    const el = box.current;
    const button = document.getElementById(by);
    if (!el || !button) return;
    const place = () => {
      const screen = { width: window.innerWidth, height: window.innerHeight };
      setSpot(placeBeside(button.getBoundingClientRect(), el.offsetWidth, screen));
    };
    place();
    // (what is in it can change its width)
    const watch = new ResizeObserver(place);
    watch.observe(el);
    addEventListener("resize", place);
    return () => {
      watch.disconnect();
      removeEventListener("resize", place);
    };
  }, [by]);

  useFocusInside(box, by);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const { key } = event;
    if (key === "Escape") {
      event.stopPropagation();
      if (!leftField(event)) act().toggleMenu(null);
      return;
    }
    const all = reachable(event.currentTarget);
    const at = all.indexOf(document.activeElement as HTMLElement);
    const go = (to: number) => {
      event.preventDefault();
      all.at(to % all.length)?.focus();
    };
    if (key === "Tab" && role === "menu") {
      event.preventDefault();
      act().toggleMenu(null);
    } else if (key === "Tab" && event.shiftKey && at <= 0) go(-1);
    else if (key === "Tab" && !event.shiftKey && at === all.length - 1) go(0);
    else if (role !== "menu") return;
    else if (key === "ArrowDown") go(at + 1);
    else if (key === "ArrowUp") go(at - 1);
    else if (key === "Home") go(0);
    else if (key === "End") go(-1);
  }

  return (
    <div
      ref={box}
      id={id}
      className={role === "menu" ? "pop menu" : "pop"}
      role={role}
      aria-label={label}
      tabIndex={-1}
      style={spot}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}
