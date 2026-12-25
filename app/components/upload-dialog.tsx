import { useLayoutEffect, useRef, useState } from "react";

import { Icon, IconButton } from "@/components/icon";
import { SignInPrompt } from "@/components/sign-in-prompt";
import { TypeChoice } from "@/components/type-choice";
import { act, type UploadItem, type UploadStage } from "@/engine/events.ts";
import type { TextChoice } from "@/engine/types.ts";
import { useEngine } from "@/hooks/use-engine";
import { sizeOf, summaryOf } from "@/lib/uploads";

/** The files to add: what is chosen, how texts are set, how far each one is, and how it went. */
export function UploadDialog() {
  const { items, running, signedOut } = useEngine((s) => s.uploads);
  const [choice, setChoice] = useState<TextChoice>(() => act().lastChoice());
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const chosen = items.filter((x) => x.stage === "chosen");
  const text = chosen.find((x) => x.text);
  const failed = items.some((x) => x.stage === "failed");
  const summary = summaryOf(items);

  useLayoutEffect(() => {
    const at = dialog.current;
    at?.showModal();
    title.current?.focus();
    return () => at?.close(); // (this puts the focus back to where it was)
  }, []);

  return (
    <dialog
      ref={dialog}
      id="uploads"
      aria-labelledby="uploads-title"
      onCancel={(event) => {
        event.preventDefault();
        act().closeUploads();
      }}
    >
      <div className="panel-head">
        <h2 ref={title} id="uploads-title" tabIndex={-1}>
          Add books
        </h2>
        <IconButton icon="close" name="Close" onClick={() => act().closeUploads()} />
      </div>
      <div className="sheet-body">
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
        <ul className="files">
          {items.map((item) => (
            <FileRow key={item.id} item={item} />
          ))}
        </ul>
        {text ? <TypeChoice sampleId={text.id} choice={choice} onChange={setChoice} /> : null}
      </div>
      <div className="sheet-foot">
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
    </dialog>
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
