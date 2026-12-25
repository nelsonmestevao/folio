import { useLayoutEffect, useRef, useState } from "react";

import { Ask } from "@/components/confirm";
import { Icon, IconButton } from "@/components/icon";
import { Sheet } from "@/components/sheet";
import { SignInPrompt } from "@/components/sign-in-prompt";
import { TypeChoice } from "@/components/type-choice";
import { act, type UploadItem, type UploadStage } from "@/engine/events.ts";
import type { TextChoice } from "@/engine/types.ts";
import { useEngine } from "@/hooks/use-engine";
import { sizeOf, summaryOf } from "@/lib/uploads";

/** The files to add: what is chosen, how texts are set, how far each one is, and how it went. */
export function UploadDialog() {
  const { items, running, signedOut, place } = useEngine((s) => s.uploads);
  const [choice, setChoice] = useState<TextChoice>(() => act().lastChoice());
  const chosen = items.filter((x) => x.stage === "chosen");
  const text = chosen.find((x) => x.text);
  const failed = items.some((x) => x.stage === "failed");
  const summary = summaryOf(items);
  const [leaving, setLeaving] = useState(false);
  const from = useRef<HTMLElement | null>(null);

  function close() {
    if (!chosen.length) return act().closeUploads();
    if (!leaving && document.activeElement instanceof HTMLElement)
      from.current = document.activeElement;
    setLeaving(!leaving);
  }

  useLayoutEffect(() => {
    if (leaving) return;
    from.current?.focus();
    from.current = null;
  }, [leaving]);

  return (
    <Sheet id="uploads" title="Add books" onClose={close}>
      <div className="sheet-body" inert={leaving}>
        {chosen.length ? (
          <p className="everyone">
            Everyone who opens Folio will see {chosen.length === 1 ? "this book" : "these books"}{" "}
            and can read {chosen.length === 1 ? "it" : "them"}. Your notes stay yours.
          </p>
        ) : null}
        <p role="status" className={summary ? "summary" : undefined}>
          {summary}
        </p>
        {signedOut ? (
          <div className="line">
            <SignInPrompt why="Sign in again to add books. You then choose the files once more." />
          </div>
        ) : null}
        {chosen.some((x) => x.loose) ? <ShelfChoice place={place} /> : null}
        <ul className="files">
          {items.map((item) => (
            <FileRow key={item.id} item={item} />
          ))}
        </ul>
        {text ? <TypeChoice sampleId={text.id} choice={choice} onChange={setChoice} /> : null}
      </div>
      {leaving ? (
        <div className="sheet-foot">
          <Ask
            keep="Keep choosing"
            sure={chosen.length === 1 ? "Leave it out" : "Leave them out"}
            onNo={() => setLeaving(false)}
            onYes={() => act().closeUploads()}
          >
            {chosen.length === 1
              ? "The book you chose is not added yet. Leave it out?"
              : `The ${chosen.length} books you chose are not added yet. Leave them out?`}
          </Ask>
        </div>
      ) : null}
      {/* (only hidden, so that the focus can go back to where it was) */}
      <div className="sheet-foot" hidden={leaving}>
        {running ? null : (
          <>
            <button type="button" className="btn" onClick={() => act().pickFiles()}>
              More files
            </button>
            <button type="button" className="btn" onClick={() => act().pickFolder()}>
              A folder
            </button>
          </>
        )}
        {failed && !running ? (
          <button type="button" className="btn" onClick={() => act().retryUploads()}>
            Try again
          </button>
        ) : null}
        {/* (one button all the way, so that the focus stays on it) */}
        <button
          type="button"
          className="btn main"
          onClick={() => (chosen.length ? act().startUploads(choice) : act().closeUploads())}
        >
          {chosen.length
            ? `Add ${chosen.length} ${chosen.length === 1 ? "book" : "books"}`
            : running
              ? "Go on in the background"
              : "Done"}
        </button>
      </div>
    </Sheet>
  );
}

/** The shelf for the files that came in no folder. */
function ShelfChoice({ place }: { place: string | null }) {
  const shelves = useEngine((s) => s.shelves);

  return (
    <label className="to-shelf">
      <span>Add to shelf</span>
      <select
        id="up-shelf"
        value={place ?? ""}
        onChange={(event) => act().placeUploads(event.target.value || null)}
      >
        <option value="">No shelf</option>
        {shelves.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

const SAID: Record<UploadStage, string> = {
  chosen: "",
  waiting: "Waits",
  going: "",
  added: "Added",
  known: "Already here",
  failed: "Not added",
  unfit: "Not a book",
};

function FileRow({ item }: { item: UploadItem }) {
  const { id, name, shelf, section, size, stage, share, why } = item;
  const place = [shelf, section].filter(Boolean).join(" / ");

  return (
    <li data-stage={stage}>
      <Icon name={stage === "added" ? "check" : item.text ? "type" : "file"} />
      <div className="w">
        <b>{name}</b>
        <small>{why ?? [place, sizeOf(size)].filter(Boolean).join(", ")}</small>
        {stage === "going" ? (
          <div
            className="meter"
            role="progressbar"
            aria-label={name}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(100 * share)}
          >
            <i style={{ width: `${(100 * share).toFixed(1)}%` }} />
          </div>
        ) : null}
      </div>
      {stage === "chosen" ? (
        <IconButton icon="close" name={`Leave out ${name}`} onClick={() => act().dropUpload(id)} />
      ) : (
        <span className="n">{stage === "going" ? `${Math.round(100 * share)}%` : SAID[stage]}</span>
      )}
    </li>
  );
}

/** Over the page while files are held over it. */
export function DropHint() {
  return (
    <div id="drop">
      <span>
        <Icon name="plus" />
      </span>
    </div>
  );
}
