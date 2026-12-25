import { type KeyboardEvent, type PointerEvent, useRef } from "react";

import { IconButton } from "@/components/icon";
import { PAPER_DOTS, RIBBON_DOTS } from "@/components/ink-tools";
import { RadioGroup } from "@/components/radio-group";
import { act, type TypingView } from "@/engine/events.ts";
import { placeNear, type ScreenBox } from "@/engine/place.ts";
import { LONGEST } from "@/engine/typed.ts";
import { useEngine } from "@/hooks/use-engine";
import { useFocusInside } from "@/hooks/use-focus-inside";
import { useSpot } from "@/hooks/use-spot";

/** On a phone the keyboard takes a part of the window: this is what it leaves. */
function seen() {
  const view = window.visualViewport;
  return {
    width: window.innerWidth,
    height: view ? view.offsetTop + view.height : window.innerHeight,
  };
}

function standNear(el: HTMLElement, box: ScreenBox) {
  const size = { width: el.offsetWidth, height: el.offsetHeight };
  const { left, top } = placeNear(box, size, seen());
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}

const STEPS: Record<string, [number, number] | undefined> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Where the words of a typed note are typed, beside it. They show on the page as they come. */
export function TypedNote() {
  const typing = useEngine((s) => s.typing);
  return typing ? <Editor key={typing.note} typing={typing} /> : null;
}

function Editor({ typing: { text, ink, paper, onPaper, full } }: { typing: TypingView }) {
  const box = useRef<HTMLDivElement>(null);
  useSpot(box, "typing", standNear);
  useFocusInside(box, "rb-type", { toBefore: true });

  function onKeyDown(event: KeyboardEvent) {
    // (they would turn the page, or take up another tool)
    if (!event.ctrlKey && !event.metaKey) event.stopPropagation();
    if (event.key === "Escape" && !event.nativeEvent.isComposing) act().closeNote();
  }

  return (
    <div
      ref={box}
      className="pop"
      id="typed-note"
      role="dialog"
      aria-label={onPaper ? "Post-it" : "Note in the margin"}
      onKeyDown={onKeyDown}
    >
      <textarea
        aria-label="What the note says"
        aria-describedby={full ? "typed-full" : undefined}
        rows={3}
        maxLength={LONGEST}
        spellCheck={false}
        value={text}
        onChange={(event) => act().typeWords(event.target.value)}
      />
      <p id="typed-full" role="status">
        {full ? "There is no room for more here." : null}
      </p>
      <div className="line">
        <RadioGroup
          className="inks"
          label="Ink"
          value={ink ?? undefined}
          options={RIBBON_DOTS}
          onPick={(id) => act().dyeNote("color", id)}
        />
        <Move />
        <IconButton icon="trash" name="Delete this note" onClick={() => act().deleteNote()} />
        <IconButton icon="check" name="Done" data-act="done" onClick={() => act().closeNote()} />
      </div>
      {onPaper ? (
        <div className="line">
          <RadioGroup
            className="inks"
            label="Post-it"
            value={paper ?? undefined}
            options={PAPER_DOTS}
            onPick={(id) => act().dyeNote("paper", id)}
          />
          <IconButton icon="fold" name="Fold it away" onClick={() => act().foldNote()} />
        </div>
      ) : null}
    </div>
  );
}

/** Dragged, it takes the note along; with the focus on it, the arrow keys do. */
function Move() {
  const held = useRef(false);

  function take(event: PointerEvent<HTMLButtonElement>) {
    held.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    act().grabNote(event.clientX, event.clientY);
  }
  function letGo() {
    if (held.current) act().layNote();
    held.current = false;
  }
  function onKeyDown(event: KeyboardEvent) {
    const step = STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    act().nudgeNote(...step);
  }

  return (
    <IconButton
      icon="move"
      name="Move it: drag, or use the arrow keys"
      data-act="move"
      onPointerDown={take}
      onPointerMove={(event) => held.current && act().carryNote(event.clientX, event.clientY)}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onKeyDown={onKeyDown}
    />
  );
}
