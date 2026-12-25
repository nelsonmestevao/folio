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
      {view ? <Slide key={view.at} view={view} /> : null}
    </Popover>
  );
}

function Slide({ view }: { view: GotoView }) {
  const { at, first, pages, last, flags } = view;
  const [picked, pick] = useState(at);
  const [typed, setTyped] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const target = typed === null ? picked : act().pageCalled(typed, picked, first);
  const page = target ?? picked;
  const invalid = target === null;
  const range = useRef<HTMLInputElement>(null);
  const byKeys = useRef(false);
  const name = act().pageName(page);

  function go() {
    if (target !== null) act().jumpTo(target);
  }

  // (the browser says so once it was let go. A key only moves it: Enter goes there.)
  const letGo = useEffectEvent(() => {
    if (!byKeys.current) go();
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
    go();
  }

  const share = (n: number) => (n - first) / Math.max(1, pages - first);

  return (
    <>
      {invalid ? (
        <div id="goto-error" role="alert">
          {view.plain
            ? `Enter a page number from ${first} to ${pages}.`
            : `Enter a printed page label or a PDF page from (${first}) to (${pages}).`}
        </div>
      ) : (
        <Preview view={view} page={page} name={name} />
      )}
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
          style={{ "--v": share(page).toFixed(4) } as CSSProperties}
          onPointerDown={() => (byKeys.current = false)}
          onChange={(event) => {
            setTyped(null);
            pick(+event.target.value);
          }}
          onKeyDown={(event) => {
            byKeys.current = true;
            onEnter(event);
          }}
        />
        <div id="goto-flags" aria-hidden="true">
          {flags.map((flag) => (
            <i key={flag} style={{ left: `${(100 * share(flag)).toFixed(2)}%` }} />
          ))}
        </div>
      </div>
      <div className="goto-num">
        <input
          type="text"
          id="goto-num"
          aria-label="Page"
          inputMode={view.plain ? "numeric" : "text"}
          enterKeyHint="go"
          autoComplete="off"
          value={typed ?? (editing ? "" : name)}
          aria-invalid={invalid}
          placeholder={name}
          aria-describedby={invalid ? "goto-error" : undefined}
          onFocus={() => setEditing(true)}
          onBlur={() => {
            setEditing(false);
            // Keep the physical page when its printed number is changed.
            if (target !== null) {
              pick(target);
              setTyped(null);
            }
          }}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={onEnter}
        />
        <span id="goto-of">/ {last}</span>
        <button type="button" className="btn main" disabled={invalid} onClick={go}>
          Go
        </button>
      </div>
      {/* what is printed on this page, where Folio couldn't tell: from here on the pages are called by that */}
      <label className="goto-own">
        <span>Printed on this page</span>
        <TextField
          type="text"
          id="goto-own"
          disabled={invalid}
          inputMode="numeric"
          value={name.startsWith("(") ? "" : name}
          onSave={(value) => {
            const label = value.trim();
            if (!label) act().numberPage(page, null);
            else if (/^\d+$/.test(label) && Number.isSafeInteger(+label) && +label > 0) {
              act().numberPage(page, +label);
            }
          }}
        />
      </label>
    </>
  );
}

function Preview({ view, page, name }: { view: GotoView; page: number; name: string }) {
  const chapter = act().chapterAt(page);
  const flagged = view.flags.includes(page);

  return (
    <div className="goto-preview" role="status">
      <Picture key={page} view={view} page={page} flagged={flagged} />
      <div>
        <strong>
          Page {name}
          {flagged ? " · Bookmarked" : ""}
        </strong>
        {chapter ? <span>{chapter}</span> : null}
      </div>
    </div>
  );
}

function Picture({ view, page, flagged }: { view: GotoView; page: number; flagged: boolean }) {
  const [picture, setPicture] = useState<string | null>(null);

  useEffect(() => {
    if (!view.loaded) return;
    // Wait for a pause in sliding. A late picture belongs to the old page.
    const timer = setTimeout(() => {
      void act().thumb(page).then(setPicture);
    }, 90);
    return () => clearTimeout(timer);
  }, [page, view.loaded]);

  return (
    <i
      aria-hidden="true"
      className={flagged ? "flagged" : undefined}
      style={{
        aspectRatio: String(view.shape),
        backgroundImage: picture ? `url(${picture})` : undefined,
      }}
    />
  );
}
