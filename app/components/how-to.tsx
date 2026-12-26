import type { ReactNode } from "react";

/** An open book, small, with what a hand does on it. */
const Drawing = ({ children }: { children: ReactNode }) => (
  <svg
    viewBox="0 0 74 52"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path
      opacity=".45"
      d="M37 46c-6-4-17-5-30-3V11c13-2 24-1 30 3 6-4 17-5 30-3v32c-13-2-24-1-30 3zM37 14v32"
    />
    {children}
  </svg>
);
const Tip = ({ x, y }: { x: number; y: number }) => (
  <circle cx={x} cy={y} r="5" fill="currentColor" stroke="none" />
);

const HOW: [drawing: ReactNode, words: string][] = [
  [
    <>
      <Tip x={61} y={29} />
      <path d="M53 29H33M38 24l-5 5 5 5" />
    </>,
    "Swipe, tap a side, or take the page by a corner",
  ],
  [
    <>
      <Tip x={37} y={27} />
      <circle cx="37" cy="27" r="9.5" />
    </>,
    "Tap the middle to show or hide the buttons",
  ],
  [
    <>
      <Tip x={28} y={34} />
      <Tip x={46} y={20} />
      <path d="M23 38l-5 4M51 16l5-4" />
    </>,
    "Pinch, or tap the text twice",
  ],
  [
    <>
      <path d="M16 24h12M54 24h12" />
      <path d="M30 16h22v16H30z" fill="currentColor" fillOpacity=".3" stroke="none" />
      <path d="M34 24h14" />
      <Tip x={43} y={31} />
    </>,
    "Drag over words with the mouse. With a finger, hold a word first, or take up Select. Then highlight, underline, copy, search or add a Post-it",
  ],
  [
    <>
      <path d="M14 18h44M14 34h30" />
      <path d="M14 24h30" stroke="var(--flag)" strokeWidth="3" />
      <Tip x={46} y={25} />
    </>,
    "The Underliner draws a line under words. Tap the line to add a Post-it, or to open the one it has",
  ],
  [
    <>
      <path d="M37 14C42 5 50 2 58 4c-7 7-12 17-21 42" />
      <Tip x={54} y={12} />
    </>,
    "Touch a page in the air and it stops",
  ],
  [
    <>
      <path d="M50 12V3h6v8" fill="var(--flag)" stroke="none" />
      <path d="M50 12V3h6v8" stroke="var(--flag)" />
    </>,
    "Tap a flag, then once more to go there",
  ],
  [
    <>
      <path d="M17 34c4-6 7-6 9-2s5 1 7-1" />
      <path d="M33 31l3-6L52 9l4 4-16 16z" />
    </>,
    "Tap a tool again for its colours and more. The open book puts it away",
  ],
  [
    <>
      <path d="M12 20h6M12 24h6M12 28h4" />
      <path d="M43 17h16v15H43z" fill="currentColor" fillOpacity=".3" />
      <path d="M46.5 22h9M46.5 26h6" />
    </>,
    "The typewriter finds blank paper as you move a note. Drag the diagonal arrow to resize a Post-it",
  ],
  [
    <>
      <path d="M30 16h9v26h-9z" fill="var(--panel)" />
      <Tip x={34.5} y={29} />
      <path d="M21 29h-7M17 25l-4 4 4 4M48 29h8M53 25l4 4-4 4" />
    </>,
    "Hold a book to move it along the shelf",
  ],
];

const KEYS = [
  ["← →", "Page, or book"],
  ["Enter", "Open"],
  ["Esc", "Close"],
  ["H U P G E", "Highlighter, Underliner, pen, pencil, eraser"],
  ["T", "Tab finds space, arrows move, Enter starts a note"],
  ["S", "Select a word. Shift and the arrows select more. Enter adds a Post-it"],
  ["H U", "With words selected, highlight or underline them"],
  ["N", "Open the next note here"],
  ["⌘ B", "Bold in a note"],
  ["⌘ I", "Italic in a note"],
  ["⌘ U", "Underline in a note"],
  ["⌘ F", "Search"],
  ["⌘ Z", "Undo; with ⇧, redo"],
  ["B", "Bookmark"],
  ["R", "Back to where you were"],
  ["+ − 0", "Zoom"],
  ["M", "Reading glass"],
  ["L", "Light and room"],
] as const;

/** How it is done: each with a small drawing, and the keys. */
export function HowTo() {
  return (
    <div data-pane="help">
      <section>
        <div className="how">
          {HOW.map(([drawing, words]) => (
            <Way key={words} drawing={drawing} words={words} />
          ))}
        </div>
      </section>
      <section className="keys">
        {KEYS.map(([keys, does]) => (
          <Key key={keys} keys={keys} does={does} />
        ))}
      </section>
    </div>
  );
}

// (a grid of two columns: each pair is two cells of it)
const Way = ({ drawing, words }: { drawing: ReactNode; words: string }) => (
  <>
    <Drawing>{drawing}</Drawing>
    <span>{words}</span>
  </>
);
const Key = ({ keys, does }: { keys: string; does: string }) => (
  <>
    <kbd>{keys}</kbd>
    <span>{does}</span>
  </>
);
