import { type KeyboardEvent, type PointerEvent, useLayoutEffect, useRef, useState } from "react";

import { Ask } from "@/components/confirm";
import { IconButton } from "@/components/icon";
import { PAPER_DOTS, RIBBON_DOTS } from "@/components/ink-tools";
import { RadioGroup } from "@/components/radio-group";
import { act, spots, type TypingView } from "@/engine/events.ts";
import { TYPEWRITER } from "@/engine/note-drawing.ts";
import { type Emphasis, hasStyle, type NoteStyle, runsOf } from "@/engine/note-text.ts";
import { placeNear, type ScreenBox } from "@/engine/place.ts";
import { LONGEST } from "@/engine/typed.ts";
import { useEngine } from "@/hooks/use-engine";
import { reachable, useFocusInside } from "@/hooks/use-focus-inside";
import { useSpot } from "@/hooks/use-spot";
import { shorten } from "@/lib/messages";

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

const STEPS: Record<string, [number, number] | undefined> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** The browser takes the keystrokes. The book draws the letters and selection. */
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
  const controls = useRef<HTMLDivElement>(null);
  const { width, pad, lead } = typing.field;
  const [range, setRange] = useState<[number, number]>([0, 0]);
  const [asking, setAsking] = useState(false);
  const asked = useRef(false);
  const bin = useRef<HTMLButtonElement>(null);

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
  useSpot(controls, "typing", standNear);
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
  }, [hand, onPaper, full, asking]);
  useFocusInside(box, "rb-type", { toBefore: true });
  // The note is kept: the focus goes back to the bin, unless someone went on typing.
  useLayoutEffect(() => {
    if (!asking && asked.current && document.activeElement !== field.current)
      bin.current?.focus({ preventScroll: true });
    asked.current = asking;
  }, [asking]);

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
      styles.find(({ key }) => key === event.key.toLowerCase());
    if (command) {
      event.preventDefault();
      event.stopPropagation();
      format(command.style);
      return;
    }
    // (they would turn the page, or take up another tool)
    if (!event.ctrlKey && !event.metaKey) event.stopPropagation();
    if (event.key !== "Escape" || event.repeat || event.nativeEvent.isComposing) return;
    if (asking) setAsking(false);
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
          setAsking(false);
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
      <div ref={controls} className="pop">
        <p id="typed-full" role="status">
          {full && !asking ? "There is no room for more here." : null}
        </p>
        {asking ? (
          <Ask
            question="Delete this note?"
            keep="Keep note"
            sure="Delete note"
            onNo={() => setAsking(false)}
            onYes={() => act().deleteNote()}
          >
            <span id="note-words" dir="auto">
              “{shorten(text.trim().replace(/\s+/g, " "))}”
            </span>
          </Ask>
        ) : (
          <>
            <div className="line">
              <Handle />
              {onPaper ? <Handle resize /> : null}
              <IconButton
                ref={bin}
                icon="trash"
                name="Delete this note"
                onClick={() => (text.trim() ? setAsking(true) : act().deleteNote())}
              />
              <IconButton
                icon="check"
                name="Done"
                data-act="done"
                onClick={() => act().closeNote()}
              />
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
          </>
        )}
      </div>
    </div>
  );
}

/** Dragged, it takes the note along; with the focus on it, the arrow keys do. */
function Handle({ resize = false }: { resize?: boolean }) {
  const held = useRef(false);

  function take(event: PointerEvent<HTMLButtonElement>) {
    held.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    act().grabNote(event.clientX, event.clientY, resize);
  }
  function letGo(event: PointerEvent<HTMLButtonElement>) {
    if (held.current) act().layNote(event.type === "pointercancel");
    held.current = false;
  }
  function onKeyDown(event: KeyboardEvent) {
    const step = STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    act().nudgeNote(...step, resize);
  }

  return (
    <IconButton
      icon={resize ? "resize" : "move"}
      name={
        resize
          ? "Resize Post-it by dragging or using the arrow keys"
          : "Move by dragging or using the arrow keys"
      }
      data-act={resize ? "resize" : "move"}
      onPointerDown={take}
      onPointerMove={(event) => held.current && act().carryNote(event.clientX, event.clientY)}
      onPointerUp={letGo}
      onPointerCancel={letGo}
      onKeyDown={onKeyDown}
    />
  );
}
