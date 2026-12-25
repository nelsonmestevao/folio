import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef, useState } from "react";

import { IconButton } from "@/components/icon";
import { PAPER_DOTS, RIBBON_DOTS } from "@/components/ink-tools";
import { RadioGroup } from "@/components/radio-group";
import { act, spots, type TypingView } from "@/engine/events.ts";
import { placeNear, type ScreenBox } from "@/engine/place.ts";
import {
  type Emphasis,
  HAND,
  hasStyle,
  LONGEST,
  type NoteStyle,
  runsOf,
  TYPEWRITER,
} from "@/engine/typed.ts";
import { useEngine } from "@/hooks/use-engine";
import { reachable, useFocusInside } from "@/hooks/use-focus-inside";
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
  const view = window.visualViewport;
  el.style.maxHeight = view ? `${Math.max(1, view.height - 16)}px` : "";
  const size = { width: el.offsetWidth, height: el.offsetHeight };
  const { left, top } = placeNear(box, size, seen());
  el.style.left = `${left}px`;
  el.style.top = `${Math.max(top, (view?.offsetTop ?? 0) + 8)}px`;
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

const styles = [
  { key: "b", style: "bold", name: "Bold", icon: <b>B</b> },
  { key: "i", style: "italic", name: "Italic", icon: <i>I</i> },
  { key: "u", style: "under", name: "Underline", icon: <u>U</u> },
] as const;

export function NoteWords({ text, styles }: { text: string; styles: Emphasis }) {
  return runsOf(styles, text).map((run, i) => {
    const words = run.bold ? <strong>{run.text}</strong> : run.text;
    const slant = run.italic ? <em>{words}</em> : words;
    return <span key={i}>{run.under ? <u>{slant}</u> : slant}</span>;
  });
}

function Editor({ typing }: { typing: TypingView }) {
  const { text, ink, paper, onPaper, full, points, hand } = typing;
  const field = useRef<HTMLTextAreaElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  const colour = RIBBON_DOTS.find((dot) => dot.value === ink)?.style.background;
  const [range, setRange] = useState<[number, number]>([0, 0]);

  function format(style: NoteStyle) {
    const input = field.current!;
    act().formatNote(style, input.selectionStart, input.selectionEnd);
    input.focus({ preventScroll: true });
  }

  const box = useRef<HTMLDivElement>(null);
  useSpot(box, "typing", standNear);
  // A phone's keyboard can slide up after the page stops moving.
  useLayoutEffect(() => {
    const view = window.visualViewport;
    const place = () => {
      const area = spots.get().typing;
      if (area && box.current) standNear(box.current, area);
    };
    place();
    view?.addEventListener("resize", place);
    return () => view?.removeEventListener("resize", place);
  }, [hand, onPaper, full]);
  useFocusInside(box, "rb-type", { toBefore: true });

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Tab") {
      const all = reachable(box.current!);
      const edge = event.shiftKey ? all[0] : all.at(-1);
      if (event.target === edge) {
        event.preventDefault();
        (event.shiftKey ? all.at(-1) : all[0])?.focus();
      }
    }
    const command =
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !event.shiftKey &&
      styles.find(({ key }) => key === event.key.toLowerCase());
    if (command) {
      event.preventDefault();
      event.stopPropagation();
      format(command.style);
      return;
    }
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
      <div
        className="note-input"
        data-hand={hand || undefined}
        style={{ fontFamily: hand ? HAND : TYPEWRITER, fontSize: hand ? 22 : 16, color: colour }}
      >
        <div ref={preview} aria-hidden="true">
          <NoteWords text={text} styles={typing} />
          {text.endsWith("\n") ? "\u200b" : null}
        </div>
        <textarea
          ref={field}
          onScroll={(event) => {
            preview.current!.scrollTop = event.currentTarget.scrollTop;
          }}
          onSelect={({ currentTarget }) =>
            setRange([currentTarget.selectionStart, currentTarget.selectionEnd])
          }
          aria-label="What the note says"
          aria-describedby={full ? "typed-full" : undefined}
          rows={2}
          maxLength={LONGEST}
          spellCheck={false}
          value={text}
          onChange={(event) => act().typeWords(event.target.value)}
        />
      </div>
      <p id="typed-full" role="status">
        {full ? "There is no room for more here." : null}
      </p>
      <div className="line">
        <button type="button" className="btn" onClick={() => act().convertNote()}>
          {onPaper ? "Back to page" : "Make post-it"}
        </button>
        <Move />
        <IconButton icon="trash" name="Delete this note" onClick={() => act().deleteNote()} />
        <IconButton icon="check" name="Done" data-act="done" onClick={() => act().closeNote()} />
      </div>
      <div className="line">
        <select
          aria-label="Note typeface"
          value={hand ? "hand" : "type"}
          onChange={(event) => act().styleNote(event.target.value === "hand", points)}
        >
          <option value="type">Typewriter</option>
          <option value="hand">Handwriting</option>
        </select>
        <button
          className="ib"
          aria-label="Smaller letters"
          title="Smaller letters"
          disabled={points <= 5}
          onClick={() => act().styleNote(hand, points - 1)}
        >
          −
        </button>
        <output aria-label="Size in points">{points}</output>
        <button
          className="ib"
          aria-label="Larger letters"
          title="Larger letters"
          disabled={points >= 18}
          onClick={() => act().styleNote(hand, points + 1)}
        >
          +
        </button>
      </div>
      <div className="line">
        <RadioGroup
          className="inks"
          label="Ink"
          value={ink ?? undefined}
          options={RIBBON_DOTS}
          onPick={(id) => act().dyeNote("color", id)}
        />
        {styles.map(({ style, name, icon, key }) => (
          <button
            type="button"
            className="ib"
            key={style}
            aria-label={name}
            aria-keyshortcuts={`Control+${key} Meta+${key}`}
            title={name + " · Selected words or the whole note"}
            aria-pressed={hasStyle(typing[style], ...range)}
            onClick={() => format(style)}
          >
            {icon}
          </button>
        ))}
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
