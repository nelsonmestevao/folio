import {
  type CSSProperties,
  type KeyboardEvent,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";

import { Popover } from "@/components/popover";
import { TextField } from "@/components/text-field";
import { act, type GotoView } from "@/engine/events.ts";
import { useEngine } from "@/hooks/use-engine";
import { enterPressed } from "@/hooks/use-focus-inside";

/** To a page: slide there, or type its number. */
export function GoToPage() {
  const view = useEngine((s) => s.goto);

  return (
    <Popover id="goto" by="rb-pages" label="Go to a page" over="tray">
      {view ? <Slide view={view} /> : null}
    </Popover>
  );
}

function Slide({ view }: { view: GotoView }) {
  const { at, first, pages, last, flags } = view;
  // (a choice is over when the pages turn meanwhile: then the slider is where you are)
  const [choice, setChoice] = useState({ from: at, page: at });
  const page = choice.from === at ? choice.page : at;
  const pick = (next: number) => setChoice({ from: at, page: next });
  // What is typed as a number; null while the field is not in use
  const [typed, setTyped] = useState<string | null>(null);
  const range = useRef<HTMLInputElement>(null);
  const byKeys = useRef(false);
  const name = act().pageName(page);

  // (the browser says so once it was let go. A key only moves it: Enter goes there.)
  const letGo = useEffectEvent(() => {
    if (!byKeys.current) act().jumpTo(page);
  });
  useEffect(() => {
    const el = range.current;
    const tell = () => letGo();
    el?.addEventListener("change", tell);
    return () => el?.removeEventListener("change", tell);
  }, []);

  function onEnter(event: KeyboardEvent) {
    if (!enterPressed(event)) return;
    event.preventDefault(); // (the focus goes back to a button, and must not press it)
    act().jumpTo(page);
  }
  function type(text: string) {
    setTyped(text);
    const found = act().pageCalled(text, page);
    if (found) pick(found);
  }

  const share = (page - first) / Math.max(1, pages - first);

  return (
    <>
      <div className="goto-track">
        <input
          ref={range}
          type="range"
          id="goto-range"
          aria-label="Page"
          aria-valuetext={`Page ${name}`}
          min={first}
          max={pages}
          value={page}
          style={{ "--v": share.toFixed(4) } as CSSProperties}
          onPointerDown={() => (byKeys.current = false)}
          onChange={(event) => pick(+event.target.value)}
          onKeyDown={(event) => {
            byKeys.current = true;
            onEnter(event);
          }}
        />
        <div id="goto-flags" aria-hidden="true">
          {flags.map((along) => (
            <i key={along} style={{ left: `${along.toFixed(2)}%` }} />
          ))}
        </div>
      </div>
      <div className="goto-num">
        <input
          type="text"
          id="goto-num"
          aria-label="Page"
          inputMode="numeric"
          enterKeyHint="go"
          autoComplete="off"
          placeholder={name}
          value={typed ?? name}
          onFocus={() => setTyped("")}
          onBlur={() => setTyped(null)}
          onChange={(event) => type(event.target.value)}
          onKeyDown={onEnter}
        />
        <span id="goto-of">/ {last}</span>
      </div>
      {/* what is printed on this page, where Folio couldn't tell: from here on the pages are called by that */}
      <label className="goto-own">
        <span>Printed on this page</span>
        <TextField
          type="text"
          id="goto-own"
          inputMode="numeric"
          value={name.startsWith("(") ? "" : name}
          onSave={(value) => {
            const printed = parseInt(value, 10);
            act().numberPage(page, Number.isFinite(printed) ? printed : null);
          }}
        />
      </label>
    </>
  );
}
