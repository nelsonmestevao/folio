import { useRef, useState } from "react";

import { Binding, Picture } from "@/components/binding-panel";
import { Confirm } from "@/components/confirm";
import { Icon, IconButton } from "@/components/icon";
import { NewShelfField } from "@/components/new-shelf-field";
import { Outline } from "@/components/outline";
import { Panel } from "@/components/panel";
import { PaperEditor } from "@/components/paper-panel";
import { readingLabel } from "@/components/reading-label";
import { type Tab, Tabs } from "@/components/tabs";
import { TextField } from "@/components/text-field";
import { act } from "@/engine/events.ts";
import { CLOTHS } from "@/engine/textures.ts";
import type { BookView } from "@/engine/views.ts";
import { useEngine } from "@/hooks/use-engine";
import { leave } from "@/hooks/use-focus-inside";
import { bytes } from "@/lib/bytes";

type Part = "reading" | "book";
const PARTS: Tab<Part>[] = [
  { key: "reading", short: "Contents", name: "Contents and marks" },
  { key: "book", short: "Book", name: "The book itself" },
];
// (the next book opens at the same part)
let lastPart: Part = "reading";

/** One book: how far you are, what is in it, how it is bound and printed. */
export function BookPanel() {
  const book = useEngine((s) => s.details);
  if (!book) return null;
  return <Details key={book.id} book={book} />;
}

function Details({ book }: { book: BookView }) {
  const { title, author, reading, look } = book;
  const empty =
    book.contents === "ready" && !book.flags.length && !book.marked.length && !book.outline.length;
  const [part, setPart] = useState(lastPart);
  // (an open book has its contents and notes in a panel of their own; what is shown stays when it closes)
  if (reading && part !== "book") setPart("book");
  // (a colour of its own stays on offer after another was tried)
  const [cloths] = useState(() => (CLOTHS.includes(look.cloth) ? CLOTHS : [look.cloth, ...CLOTHS]));

  function show(next: Part) {
    lastPart = next;
    setPart(next);
  }

  return (
    <Panel side="right" label="About this book" title={title} bare back="details-btn">
      <div className="this-book">
        <div id="d-cover">
          <Picture book={book} what="cover" look={look} height={116} />
        </div>
        <div>
          <h1>{title}</h1>
          {author ? <p>{author}</p> : null}
          <small className="quiet">
            {book.pages} {book.pages === 1 ? "page" : "pages"}
          </small>
        </div>
      </div>
      <GoOn book={book} />
      {reading || empty ? null : (
        <Tabs
          label="About this book"
          tabs={PARTS}
          tab={part}
          onPick={show}
          style={{ marginTop: 22 }}
        />
      )}
      {!empty && part === "reading" ? (
        <Inside book={book} />
      ) : (
        <Itself book={book} cloths={cloths} />
      )}
    </Panel>
  );
}

/** Go on reading, and how far you are. */
function GoOn({ book: { id, reading, at, last, read } }: { book: BookView }) {
  const name = readingLabel(at);

  return (
    <div className="goon">
      <div className="meter">
        <i style={{ width: `${read}%` }} />
      </div>
      <span className="quiet">{reading ? `${at} / ${last}` : `${read}%`}</span>
      {reading ? null : (
        <button
          type="button"
          className="btn main"
          data-act="open"
          aria-label={name}
          title={name}
          onClick={() => act().openAt(id)}
        >
          <Icon name="open" />
          <span className="w">{name}</span>
        </button>
      )}
    </div>
  );
}

/** What is in it: bookmarks, the pages you wrote on, the contents. */
function Inside({ book: { id, flags, marked, outline, here, contents } }: { book: BookView }) {
  const go = (page: number) => act().openAt(id, page);

  return (
    <div data-pane="reading">
      {contents !== "ready" ? (
        <p className="quiet" role="status">
          {contents === "loading"
            ? "Loading contents and marks…"
            : "Some contents or marks could not be loaded. Reopen this panel to try again."}
        </p>
      ) : null}
      {flags.length ? (
        <section id="d-flags">
          <div className="chips">
            {flags.map(({ page, label, name }) => (
              <button
                key={page}
                type="button"
                className="strip"
                data-page={page}
                aria-label={name ? `Bookmark: ${name}, page ${label}` : `Bookmark, page ${label}`}
                onClick={() => go(page)}
              >
                {name || label}
              </button>
            ))}
          </div>
        </section>
      ) : null}
      {marked.length ? (
        <section id="d-marks">
          <div className="chips">
            <span className="mark">
              <Icon name="mark" />
            </span>
            {marked.map(({ page, label }) => (
              <button
                key={page}
                type="button"
                data-page={page}
                aria-label={`Your marks on page ${label}`}
                onClick={() => go(page)}
              >
                {label}
              </button>
            ))}
          </div>
        </section>
      ) : null}
      {outline.length ? (
        <section id="d-outline">
          <Outline rows={outline} here={here} onGo={go} />
        </section>
      ) : null}
    </div>
  );
}

/** The book itself: its names, its place, its binding and its paper. */
function Itself({ book, cloths }: { book: BookView; cloths: string[] }) {
  const { id, title, author, canEdit, paper, ownPaper, sheet, fileName, size, pages } = book;

  return (
    <div data-pane="book">
      {canEdit ? (
        <section>
          <div className="card">
            <TextField
              id="f-title"
              aria-label="Title"
              value={title}
              onSave={(value) => act().renameBook(id, { title: value })}
            />
            <TextField
              id="f-author"
              aria-label="Author"
              placeholder="Author"
              value={author}
              onSave={(value) => act().renameBook(id, { author: value })}
            />
          </div>
        </section>
      ) : null}
      <Place book={book} />
      <Binding book={book} cloths={cloths} />
      <section>
        <h3>Paper</h3>
        <PaperEditor
          paper={paper}
          sheet={sheet}
          onChange={(next, final) => act().setPaper(id, next, final)}
        />
        {ownPaper ? (
          <button
            type="button"
            className="btn"
            data-act="paper-lib"
            onClick={(event) => {
              leave(event.currentTarget); // (the button goes)
              act().setPaper(id, null, true);
            }}
          >
            Like the others
          </button>
        ) : null}
      </section>
      <section>
        <p className="quiet file">
          {fileName}
          <br />
          {bytes(size)}, {pages} pages
        </p>
        <div className="confirm" style={{ marginTop: 12 }}>
          <IconButton
            className="btn"
            icon="share"
            name="Export the PDF with its marks"
            data-act="export"
            onClick={() => act().exportBook(id)}
          />
          {canEdit ? (
            <Confirm
              act="remove"
              name="Remove the book"
              sure="Remove it, for everyone"
              keep="Keep it"
              onYes={() => act().removeBook(id)}
            >
              Everyone loses this book. Notes in it can no longer be reached.
            </Confirm>
          ) : null}
        </div>
      </section>
    </div>
  );
}

const NEW = "__new";

/** Which of your shelves it stands on, and in which section. */
function Place({ book: { id, shelf, section, sections } }: { book: BookView }) {
  const shelves = useEngine((s) => s.shelves);
  const [naming, setNaming] = useState(false);
  const select = useRef<HTMLSelectElement>(null);

  function pick(value: string) {
    setNaming(value === NEW);
    if (value !== NEW) act().putOnShelf(id, value || null);
  }
  function make(name: string) {
    act().putOnNewShelf(id, name);
    setNaming(false);
    select.current?.focus();
  }

  return (
    <section>
      <h3>Shelf</h3>
      <div className="card">
        <select
          ref={select}
          id="f-shelf"
          aria-label="Shelf"
          value={naming ? NEW : (shelf ?? "")}
          onChange={(event) => pick(event.target.value)}
        >
          <option value="">On no shelf</option>
          {shelves.map(({ id: its, name }) => (
            <option key={its} value={its}>
              {name}
            </option>
          ))}
          <option value={NEW}>New shelf …</option>
        </select>
        {naming ? (
          <NewShelfField
            id="f-new-shelf"
            label="Name of the new shelf"
            placeholder="Its name"
            asked
            onMake={make}
          />
        ) : null}
        {shelf && !naming ? (
          <>
            <TextField
              id="f-section"
              aria-label="Section"
              placeholder="Section"
              list="f-sections"
              value={section}
              onSave={(value) => act().setSection(id, value)}
            />
            <datalist id="f-sections">
              {sections.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </>
        ) : null}
      </div>
    </section>
  );
}
