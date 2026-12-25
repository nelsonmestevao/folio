import { useRef } from "react";

import { Icon } from "@/components/icon";
import { act } from "@/engine/events.ts";
import type { FlagTipView } from "@/engine/events.ts";
import { placeAside, type ScreenBox } from "@/engine/place.ts";
import { useEngine } from "@/hooks/use-engine";
import { useSpot } from "@/hooks/use-spot";

function standAside(el: HTMLElement, box: ScreenBox) {
  const size = { width: el.offsetWidth, height: el.offsetHeight };
  const screen = { width: window.innerWidth, height: window.innerHeight };
  const { left, top } = placeAside(box, size, screen);
  el.style.transform = `translate(${left}px, ${top}px)`;
  el.classList.add("on"); // (it fades in once it has a place)
}

/** The label of a flag that is raised: where it leads. */
export function FlagTip() {
  const flag = useEngine((s) => s.flag);
  return flag ? <Label key={flag.key} flag={flag} /> : null;
}

function Label({ flag: { name, label } }: { flag: FlagTipView }) {
  const tip = useRef<HTMLButtonElement>(null);
  useSpot(tip, "flag", standAside);

  return (
    <button
      ref={tip}
      type="button"
      id="flag-tip"
      aria-label={`Go to page ${label}`}
      title={`Go to page ${label}`}
      onClick={() => act().goToFlag()}
    >
      <span className="w">{name || label}</span>
      {name ? <span className="n">{label}</span> : null}
      <Icon name="right" />
    </button>
  );
}
