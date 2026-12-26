import {
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
  useLayoutEffect,
  useRef,
} from "react";

import { Ask } from "@/components/confirm";
import { IconButton } from "@/components/icon";
import { PAPER_DOTS, RIBBON_DOTS } from "@/components/ink-tools";
import { RadioGroup } from "@/components/radio-group";
import { act, type TypingView } from "@/engine/events.ts";
import { hasStyle, type NoteStyle } from "@/engine/note-text.ts";
import { reachable } from "@/hooks/use-focus-inside";
import { useNarrow } from "@/hooks/use-phone-shelf";
import { shorten } from "@/lib/messages";

/** What stands beside a note: the row of buttons, or what one of them opened in its place. */
export type NoteView = "row" | "paper" | "letters" | "more" | "ask";

export const STYLES = [
  { key: "b", style: "bold", name: "Bold", icon: <b>B</b> },
  { key: "i", style: "italic", name: "Italic", icon: <i>I</i> },
  { key: "u", style: "under", name: "Underline", icon: <u>U</u> },
] as const;

type ControlsProps = {
  box: RefObject<HTMLDivElement | null>;
  typing: TypingView;
  /** The words that are selected */
  range: [number, number];
  view: NoteView;
  onView: (view: NoteView) => void;
  onStyle: (style: NoteStyle) => void;
};

/** One row beside the note. What needs more room opens in its place, with a way back. */
export function NoteControls({ box, typing, range, view, onView, onStyle }: ControlsProps) {
  const { text, full } = typing;
  const was = useRef(view);

  // (the button that was pressed went: by keyboard you go on in what it opened, or from that button again)
  useLayoutEffect(() => {
    const [from, at] = [was.current, document.activeElement];
    was.current = view;
    if (from === view || !box.current || (at && at !== document.body)) return;
    const opener = box.current.querySelector<HTMLElement>(`[data-view="${from}"]`);
    (view === "row" && opener ? opener : reachable(box.current)[0])?.focus({ preventScroll: true });
  }, [box, view]);

  return (
    <div
      ref={box}
      className="pop"
      data-shows={view}
      // (the words keep the focus, and a phone its keyboard)
      onMouseDown={(event) => event.preventDefault()}
    >
      <p id="typed-full" role="status">
        {full && view !== "ask" ? "There is no room for more here." : null}
      </p>
      {view === "row" ? <Row typing={typing} onView={onView} /> : null}
      {view === "more" ? (
        <div className="line">
          <Back onView={onView} />
          <Handle resize />
          <Fold />
        </div>
      ) : null}
      {view === "paper" ? <Papers typing={typing} onView={onView} /> : null}
      {view === "letters" ? (
        <Letters typing={typing} range={range} onView={onView} onStyle={onStyle} />
      ) : null}
      {view === "ask" ? (
        <Ask
          question={typing.lined ? "Delete the note? The line stays." : "Delete this note?"}
          keep="Keep note"
          sure="Delete note"
          onNo={() => onView("row")}
          onYes={() => act().deleteNote()}
        >
          <span id="note-words" dir="auto">
            “{shorten(text.trim().replace(/\s+/g, " "))}”
          </span>
        </Ask>
      ) : null}
    </div>
  );
}

type ViewProps = Pick<ControlsProps, "typing" | "onView">;

const Back = ({ onView }: Pick<ControlsProps, "onView">) => (
  <IconButton icon="left" name="Back" data-act="back" onClick={() => onView("row")} />
);

const Fold = () => <IconButton icon="fold" name="Fold it away" onClick={() => act().foldNote()} />;

function Row({ typing: { text, paper, onPaper }, onView }: ViewProps) {
  const phone = useNarrow();
  const dot = PAPER_DOTS.find((x) => x.value === paper);

  return (
    <div className="line">
      {onPaper ? (
        <button
          type="button"
          className="ib"
          data-view="paper"
          aria-label="Colour"
          title="Colour"
          onClick={() => onView("paper")}
        >
          <i className="dot" style={dot?.style} />
        </button>
      ) : null}
      <button
        type="button"
        className="ib letters"
        data-view="letters"
        aria-label="Letters"
        title="Letters"
        onClick={() => onView("letters")}
      >
        Aa
      </button>
      {onPaper && !phone ? (
        <>
          <Handle resize />
          <Fold />
        </>
      ) : null}
      <IconButton
        icon="trash"
        name="Delete this note"
        data-view="ask"
        onClick={() => (text.trim() ? onView("ask") : act().deleteNote())}
      />
      {onPaper && phone ? (
        <IconButton icon="more" name="More" data-view="more" onClick={() => onView("more")} />
      ) : null}
      <IconButton icon="check" name="Done" data-act="done" onClick={() => act().closeNote()} />
    </div>
  );
}

function Papers({ typing: { paper }, onView }: ViewProps) {
  // (the arrow keys try one after the other; a click or Enter is a choice)
  return (
    <div className="line">
      <Back onView={onView} />
      <div
        className="picks"
        onClick={(event) => (event.target as Element).closest("[role=radio]") && onView("row")}
      >
        <RadioGroup
          className="inks"
          label="Post-it"
          value={paper ?? undefined}
          options={PAPER_DOTS}
          onPick={(id) => act().dyeNote("paper", id)}
        />
      </div>
    </div>
  );
}

const HANDS = [
  { value: "type", children: "Typewriter" },
  { value: "hand", children: "Handwriting" },
];

function Letters({ typing, range, onView, onStyle }: Omit<ControlsProps, "box" | "view">) {
  const { hand, points, ink } = typing;

  return (
    <>
      <div className="line">
        <Back onView={onView} />
        <RadioGroup
          className="seg"
          label="Note typeface"
          value={hand ? "hand" : "type"}
          options={HANDS}
          onPick={(id) => act().styleNote(id === "hand", points)}
        />
      </div>
      <div className="line">
        <button
          type="button"
          className="ib"
          aria-label="Smaller letters"
          title="Smaller letters"
          aria-disabled={points <= 5}
          onClick={() => points > 5 && act().styleNote(hand, points - 1)}
        >
          −
        </button>
        <output aria-label="Size in points">{points}</output>
        <button
          type="button"
          className="ib"
          aria-label="Larger letters"
          title="Larger letters"
          aria-disabled={points >= 18}
          onClick={() => points < 18 && act().styleNote(hand, points + 1)}
        >
          +
        </button>
        {STYLES.map(({ style, name, icon, key }) => (
          <button
            type="button"
            className="ib"
            key={style}
            aria-label={name}
            aria-keyshortcuts={`Control+${key} Meta+${key}`}
            title={`${name} · Selected words or the whole note`}
            aria-pressed={hasStyle(typing[style], ...range)}
            onClick={() => onStyle(style)}
          >
            {icon}
          </button>
        ))}
      </div>
      <div className="line">
        <RadioGroup
          className="inks"
          label="Ink"
          value={ink ?? undefined}
          options={RIBBON_DOTS}
          onPick={(id) => act().dyeNote("color", id)}
        />
        <Handle />
      </div>
    </>
  );
}

const STEPS: Record<string, [number, number] | undefined> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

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
