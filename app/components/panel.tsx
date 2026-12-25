import { type KeyboardEvent, type ReactNode, type UIEvent, useRef, useState } from "react";

import { IconButton } from "@/components/icon";
import { act } from "@/engine/events.ts";
import { isShortcut, TYPED } from "@/engine/keys.ts";
import { leftField, useFocusInside } from "@/hooks/use-focus-inside";

type PanelProps = {
  id?: string;
  side: "left" | "right";
  /** What it is called, for a screen reader */
  label: string;
  /** In its head. A `bare` one shows it only once its own head is scrolled away. */
  title: string;
  titleHidden?: boolean;
  bare?: boolean;
  /** Between the title and the × */
  tools?: ReactNode;
  /** The id of the button that gets the focus when the one that opened it is gone */
  back: string;
  children: ReactNode;
};

/** What stands at the side of the room. The engine says which one is open. */
export function Panel(props: PanelProps) {
  const { id = "panel", side, label, title, titleHidden, bare, tools, back, children } = props;
  const box = useRef<HTMLElement>(null);
  const [scrolled, setScrolled] = useState(false);

  useFocusInside(box, back, { onBox: true, toBefore: true });

  // A key that is pressed in here is for what has the focus, and the shelf or the page behind hears nothing of it: only
  // of the shortcuts, unless someone is typing. While the focus is on the panel itself, keys are theirs as before.
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const { key, currentTarget } = event;
    const target = event.target as Element;
    if (key === "Escape") {
      event.stopPropagation();
      if (!leftField(event)) act().closePanel();
      return;
    }
    if (target === currentTarget) return;
    if (!isShortcut(key) || target.matches(TYPED)) event.stopPropagation();
  }

  const onScroll = (event: UIEvent<HTMLElement>) => setScrolled(event.currentTarget.scrollTop > 12);

  return (
    <aside
      ref={box}
      id={id}
      className="panel"
      data-side={side}
      data-bare={bare || undefined}
      data-scrolled={(bare && scrolled) || undefined}
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div className="panel-head">
        <h2 id="panel-name" hidden={titleHidden}>
          {title}
        </h2>
        <div className="panel-tools">{tools}</div>
        <IconButton id="panel-close" icon="close" name="Close" onClick={() => act().closePanel()} />
      </div>
      <div className="panel-body" onScroll={bare ? onScroll : undefined}>
        {children}
      </div>
    </aside>
  );
}
