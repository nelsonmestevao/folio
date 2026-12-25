import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { act, engineState } from "@/engine/events.ts";
import { placeBeside, type Spot } from "@/engine/place.ts";
import { leftField, reachable, useFocusInside } from "@/hooks/use-focus-inside";

type PopoverProps = {
  id: string;
  /** The id of the button that it belongs to: it stands beside it, and the focus goes back there */
  by: string;
  label: string;
  /** menu: a list of things to do, to go through with the arrow keys */
  role?: "menu" | "dialog";
  /** tray: its button is in the tray, and it stands over that, `gap` px higher */
  over?: "tray";
  gap?: number;
  children: ReactNode;
};

/**
 * What opens from a button in the bar or the tray. The engine says which one is open, and closes it on a tap beside it.
 * engine/keys.ts says which keys it leaves alone while the focus is in here.
 */
export function Popover({ id, by, label, role = "dialog", over, gap, children }: PopoverProps) {
  const box = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<Spot>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const place = () => {
      const button = document.getElementById(by);
      if (!button) return;
      const screen = { width: window.innerWidth, height: window.innerHeight };
      const tray = over && document.getElementById(over)?.getBoundingClientRect().top;
      setSpot(placeBeside(button.getBoundingClientRect(), el.offsetWidth, screen, tray, gap));
    };
    // (what is in it can change its width, and the bar can replace its button on rotation)
    const watch = new ResizeObserver(place);
    watch.observe(el);
    const anchor = document.getElementById(by);
    if (anchor) watch.observe(anchor);
    place();
    addEventListener("resize", place);
    return () => {
      watch.disconnect();
      removeEventListener("resize", place);
    };
  }, [by, over, gap]);

  // (after a shortcut the keys are still for the shelf or the book: Tab leads into the box)
  const [byShortcut] = useState(() => engineState.get().byShortcut);
  useFocusInside(box, by, { onBox: byShortcut, toBefore: byShortcut });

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
      style={{ ...spot, "--from": spot.bottom === undefined ? "-8px" : "8px" } as CSSProperties}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}
