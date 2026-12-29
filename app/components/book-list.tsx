import { type CSSProperties, useLayoutEffect, useMemo, useRef, useState } from "react";

import { Ask } from "@/components/confirm";
import { Icon, IconButton } from "@/components/icon";
import { Panel } from "@/components/panel";
import { Search } from "@/components/search";
import { act, type BookRow } from "@/engine/events.ts";
import { useEngine } from "@/hooks/use-engine";
import { leave } from "@/hooks/use-focus-inside";
import { matching } from "@/lib/search";

/** Every book. Tap one to go to it. With the ticks: tap several of yours, or all of them, and the bin takes them. */
export function BookList() {
  const { books, here, searched } = useEngine(({ books, here, searched }) => ({
    books,
    here,
    searched,
  }));
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(here);
  // null: a tap goes to a book, and ticks none
  const [ticked, setTicked] = useState<ReadonlySet<string> | null>(null);
  const [asking, setAsking] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const scroll = useRef<number | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const several = useRef<HTMLButtonElement>(null);
  const shown = useMemo(() => matching(books, query), [books, query]);
  const at = Math.max(
    0,
    shown.findIndex((book) => book.id === cursor),
  );
  const active = ticked ? undefined : shown[at];
  const yours = shown.filter((b) => b.canEdit);
  const selected = yours.filter((b) => ticked?.has(b.id));
  const count = selected.length;
  const all = count > 0 && count === yours.length;
  const filter = query.trim();
  const confirm = asking && count > 0;
  const remove = `Delete ${count} ${count === 1 ? "book" : "books"}`;
  const bin = useRef<HTMLButtonElement>(null);

  // If the books are kept, return to the same part of the list.
  useLayoutEffect(() => {
    if (confirm || scroll.current === null) return;
    bin.current?.focus({ preventScroll: true });
    if (list.current) list.current.scrollTop = scroll.current;
    scroll.current = null;
  }, [confirm]);

  useLayoutEffect(() => {
    if (active) list.current?.querySelector(".active")?.scrollIntoView({ block: "nearest" });
  }, [active, query]);

  useLayoutEffect(() => {
    if (searched) field.current?.focus();
  }, [searched]);

  function filterBooks(value: string) {
    setQuery(value);
    setCursor(null);
  }

  function clear() {
    filterBooks("");
    (ticked ? several : field).current?.focus();
  }

  function open() {
    if (!active) {
      if (field.current) leave(field.current);
      return;
    }
    (document.activeElement as HTMLElement | null)?.blur();
    act().openAt(active.id);
  }

  function go(id: string) {
    // (you are at the shelf now, where Enter opens the book)
    (document.activeElement as HTMLElement | null)?.blur();
    act().goToBook(id);
  }

  function tick(book: BookRow) {
    if (!book.canEdit) return;
    const next = new Set(ticked);
    if (!next.delete(book.id)) next.add(book.id);
    setAsking(false);
    setTicked(next);
  }

  const tools = (
    <>
      {!ticked ? (
        <Search
          ref={field}
          id="f-books"
          label="Search your books"
          value={query}
          found={filter ? shown.length : null}
          placeholder="Search by title or author"
          onChange={filterBooks}
          onStep={(by) => setCursor(shown[at + by]?.id ?? active?.id ?? null)}
          onEnter={open}
        />
      ) : count && !confirm ? (
        <IconButton
          icon="trash"
          ref={bin}
          name={remove}
          data-act="delete"
          onClick={() => {
            scroll.current = list.current?.scrollTop ?? 0;
            setAsking(true);
          }}
        />
      ) : null}
      {ticked || yours.length ? (
        <IconButton
          ref={several}
          icon="select"
          name="Tick several"
          aria-pressed={!!ticked}
          onClick={() => {
            setTicked(ticked ? null : new Set());
            setAsking(false);
          }}
        />
      ) : null}
    </>
  );

  return (
    <Panel
      id="book-list"
      side="left"
      label="All books"
      title={`${count} selected`}
      titleHidden={!ticked}
      tools={tools}
      back="now-btn"
    >
      {confirm ? (
        <Ask
          sure={remove}
          keep={count === 1 ? "Keep book" : "Keep books"}
          onYes={() => act().removeBooks(selected.map((b) => b.id))}
          onNo={() => setAsking(false)}
        >
          Everyone loses {count === 1 ? "this book" : "these books"}. Notes in{" "}
          {count === 1 ? "it" : "them"} can no longer be reached.
        </Ask>
      ) : ticked ? (
        <>
          <div className="line filter">
            {filter ? (
              <button
                type="button"
                className="btn"
                aria-label={`Clear filter “${filter}”`}
                onClick={clear}
              >
                <span>{filter}</span>
                <Icon name="close" />
              </button>
            ) : null}
            <small className="quiet">
              {shown.length} of {books.length} {books.length === 1 ? "book" : "books"}
            </small>
          </div>
          <div className="line filter">
            <button
              type="button"
              className="btn"
              disabled={!yours.length}
              onClick={() => {
                setAsking(false);
                setTicked(new Set(all ? [] : yours.map((b) => b.id)));
              }}
            >
              <Icon name="all" />
              {all
                ? "Clear selection"
                : `Select ${yours.length} ${yours.length === 1 ? "book" : "books"}`}
            </button>
            {shown.length > yours.length ? <small className="quiet">Only your books</small> : null}
          </div>
        </>
      ) : null}
      {!shown.length && filter ? (
        <div className="no-books">
          <Icon name="loupe" />
          <h3 role="status">No books match “{filter}”</h3>
          <p className="quiet">Try a different title or author.</p>
          <button type="button" className="btn main" onClick={clear}>
            Show all books
          </button>
        </div>
      ) : null}
      {active ? (
        <div className="book-count">
          {filter ? "Results" : "All books"} <span className="quiet">{shown.length}</span>
          <span className="sr-only" role="status">
            {active.title}, {at + 1} of {shown.length}
          </span>
        </div>
      ) : null}
      <ul ref={list} className={ticked ? "rows books selecting" : "rows books"}>
        {(confirm ? selected : shown).map((book) => (
          <Row
            key={book.id}
            book={book}
            here={book.id === here}
            onOpen={book === active ? open : undefined}
            ticked={ticked ? ticked.has(book.id) : null}
            onTap={confirm ? undefined : () => (ticked ? tick(book) : go(book.id))}
          />
        ))}
      </ul>
      {active ? (
        <div className="book-keys quiet" aria-hidden="true">
          <span>↑ ↓ Choose</span>
          <span>↵ Open</span>
          <span>Esc Back</span>
        </div>
      ) : null}
    </Panel>
  );
}

type RowProps = {
  book: BookRow;
  here: boolean;
  /** null: nothing is ticked now */
  ticked: boolean | null;
  onOpen: (() => void) | undefined;
  onTap: (() => void) | undefined;
};

function Row({ book, here, ticked, onTap, onOpen }: RowProps) {
  const { spine } = book;

  return (
    <li className={ticked ? "picked" : onOpen ? "active" : undefined}>
      <button
        type="button"
        data-id={book.id}
        aria-current={here || undefined}
        aria-pressed={ticked ?? undefined}
        aria-disabled={(ticked !== null && !book.canEdit) || undefined}
        disabled={!onTap}
        onClick={onTap}
      >
        <span className="tick" aria-hidden="true">
          <Icon name="check" />
        </span>
        <span className="sp" aria-hidden="true">
          <i
            className="cloth"
            data-kind={spine.kind}
            style={{ "--w": spine.w, "--h": spine.h, "--c": spine.cloth } as CSSProperties}
          />
        </span>
        <span className="w">
          <b>{book.title}</b>
          {book.author || book.shelf ? (
            <small>{[book.author, book.shelf].filter(Boolean).join(" · ")}</small>
          ) : null}
        </span>
        {book.read ? (
          <span
            className="ring"
            style={{ "--p": book.read } as CSSProperties}
            role="img"
            aria-label={`${book.read} percent read`}
          />
        ) : null}
      </button>
      {onOpen ? (
        <button
          type="button"
          className="open-result"
          onClick={onOpen}
          aria-label={`Open ${book.title}`}
        >
          <span>
            Open <kbd>↵</kbd>
          </span>
        </button>
      ) : null}
    </li>
  );
}
