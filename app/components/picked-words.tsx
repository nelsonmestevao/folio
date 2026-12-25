import { useRef } from "react";

import { IconButton } from "@/components/icon";
import { act } from "@/engine/events.ts";
import { placeOver, type ScreenBox } from "@/engine/place.ts";
import { useEngine } from "@/hooks/use-engine";
import { useSpot } from "@/hooks/use-spot";

function standOver(el: HTMLElement, box: ScreenBox) {
  const size = { width: el.offsetWidth, height: el.offsetHeight };
  const screen = { width: window.innerWidth, height: window.innerHeight };
  const { left, top } = placeOver(box, size, screen);
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}

/** What can be done with words that were picked up from a page. */
export function PickedWords() {
  const markers = useEngine((s) => s.picked);
  return markers ? <Tools markers={markers} /> : null;
}

type ToolsProps = { markers: { tool: "yellow" | "pink"; name: string; colour: string }[] };

function Tools({ markers }: ToolsProps) {
  const box = useRef<HTMLDivElement>(null);
  useSpot(box, "picked", standOver);

  return (
    <div ref={box} className="pop" id="picked" role="group" aria-label="These words">
      <IconButton icon="copy" name="Copy" data-act="copy" onClick={() => act().copyPicked()} />
      {markers.map(({ tool, name, colour }) => (
        <button
          key={tool}
          type="button"
          className="ib"
          data-mark={tool}
          aria-label={`Highlight, ${name}`}
          title={`Highlight, ${name}`}
          onClick={() => act().markPicked(tool)}
        >
          <i className="dot" style={{ background: colour }} />
        </button>
      ))}
      <IconButton
        icon="loupe"
        name="Find in this book"
        data-act="find"
        onClick={() => act().findPicked()}
      />
    </div>
  );
}
