import { type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";

import { NoteControls, type NoteView, STYLES } from "@/components/note-controls";
import { act, spots, type TypingView } from "@/engine/events.ts";
import { TYPEWRITER } from "@/engine/note-drawing.ts";
import { type Emphasis, type NoteStyle, runsOf } from "@/engine/note-text.ts";
import { placeNear, type ScreenBox } from "@/engine/place.ts";
import { LONGEST } from "@/engine/typed.ts";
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

function placeEditor(el: HTMLElement, box: ScreenBox) {
  el.style.left = `${box.l}px`;
  el.style.top = `${box.t}px`;
  el.style.width = `${box.r - box.l}px`;
  el.style.height = `${box.b - box.t}px`;
}

function standNear(el: HTMLElement, box: ScreenBox) {
  const view = window.visualViewport;
  el.style.maxHeight = view ? `${Math.max(1, view.height - 16)}px` : "";
  const screen = seen();
  const width = el.offsetWidth;
  if (box.l < width + 22 && screen.width - box.r < width + 22) {
    const above = box.t - (view?.offsetTop ?? 0) - 30;
    const below = screen.height - box.b - 34;
    el.style.maxHeight = `${Math.max(66, above, below)}px`;
  }
  const { left, top } = placeNear(box, { width, height: el.offsetHeight }, screen);
  el.style.left = `${left}px`;
  el.style.top = `${Math.max(top, (view?.offsetTop ?? 0) + 8)}px`;
}

/** The browser takes the keystrokes. The book draws the letters and selection. */
export function TypedNote() {
  const typing = useEngine((s) => s.typing);
  return typing ? <Editor key={typing.note} typing={typing} /> : null;
}

export function NoteWords({ text, styles }: { text: string; styles: Emphasis }) {
  return runsOf(styles, text).map((run, i) => {
    const words = run.bold ? <strong>{run.text}</strong> : run.text;
    const slant = run.italic ? <em>{words}</em> : words;
    return <span key={i}>{run.under ? <u>{slant}</u> : slant}</span>;
  });
}

function Editor({ typing }: { typing: TypingView }) {
  const { text, onPaper, full, hand } = typing;
  const field = useRef<HTMLTextAreaElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  const { width, pad, lead } = typing.field;
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [view, setView] = useState<NoteView>("row");
  const asking = view === "ask";

  function select(input: HTMLTextAreaElement) {
    const { selectionStart, selectionEnd } = input;
    setRange([selectionStart, selectionEnd]);
    act().selectNote(selectionStart, selectionEnd);
  }

  function format(style: NoteStyle) {
    const input = field.current!;
    act().formatNote(style, input.selectionStart, input.selectionEnd);
    input.focus({ preventScroll: true });
  }

  const box = useRef<HTMLDivElement>(null);
  useSpot(box, "typing", placeEditor);
  useSpot(controls, "typing", standNear, view);
  // A phone's keyboard can slide up after the page stops moving.
  useLayoutEffect(() => {
    const view = window.visualViewport;
    const place = () => {
      const area = spots.get().typing;
      if (area && controls.current) standNear(controls.current, area);
    };
    place();
    const resize = () => {
      place();
      const input = field.current;
      if (input) act().selectNote(input.selectionStart, input.selectionEnd);
    };
    view?.addEventListener("resize", resize);
    return () => view?.removeEventListener("resize", resize);
  }, [hand, onPaper, full, view]);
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
      !asking &&
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !event.shiftKey &&
      STYLES.find(({ key }) => key === event.key.toLowerCase());
    if (command) {
      event.preventDefault();
      event.stopPropagation();
      format(command.style);
      return;
    }
    // (they would turn the page, or take up another tool)
    if (!event.ctrlKey && !event.metaKey) event.stopPropagation();
    if (event.key !== "Escape" || event.repeat || event.nativeEvent.isComposing) return;
    if (view !== "row") setView("row");
    else act().closeNote();
  }

  return (
    <div
      ref={box}
      id="typed-note"
      role="dialog"
      aria-label={onPaper ? "Post-it" : "Note in the margin"}
      onKeyDown={onKeyDown}
    >
      <textarea
        ref={field}
        style={{
          fontFamily: TYPEWRITER,
          fontSize: `${100 / width}cqw`,
          lineHeight: lead,
          padding: `${pad}em`,
        }}
        // (Tab stays with the question. A tap on the words keeps the note.)
        tabIndex={asking ? -1 : undefined}
        onFocus={({ currentTarget }) => {
          if (asking) setView("row");
          select(currentTarget);
        }}
        onSelect={({ currentTarget }) => select(currentTarget)}
        dir="auto"
        aria-label="What the note says"
        aria-describedby={full ? "typed-full" : undefined}
        maxLength={LONGEST}
        spellCheck={false}
        value={text}
        onChange={({ currentTarget }) => {
          act().typeWords(currentTarget.value);
          select(currentTarget);
        }}
      />
      <NoteControls
        box={controls}
        typing={typing}
        range={range}
        view={view}
        onView={setView}
        onStyle={format}
      />
    </div>
  );
}
