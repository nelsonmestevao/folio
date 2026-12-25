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
  // null: a tap goes to a book, and ticks none
  const [ticked, setTicked] = useState<ReadonlySet<string> | null>(null);
  const [asking, setAsking] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const several = useRef<HTMLButtonElement>(null);
  const shown = useMemo(() => matching(books, query), [books, query]);
  const yours = shown.filter((b) => b.canEdit);
  const count = ticked?.size ?? 0;

  useLayoutEffect(() => {
    if (searched) field.current?.focus();
  }, [searched]);

  function go(id: string) {
    // (you are at the shelf now, where Enter opens the book)
    (document.activeElement as HTMLElement | null)?.blur();
    act().goToBook(id);
  }

  function tick(book: BookRow) {
    if (!book.canEdit) return;
    const next = new Set(ticked);
    if (!next.delete(book.id)) next.add(book.id);
    setTicked(next);
  }

  function tickAll() {
    const all = yours.map((b) => b.id);
    setTicked(new Set(all.length === count ? [] : all));
  }

  const tools = (
    <>
      {ticked ? null : (
        <Search
          ref={field}
          id="f-books"
          label="Search your books"
          value={query}
          found={query.trim() ? shown.length : null}
          onChange={setQuery}
          onEnter={() => (shown[0] ? go(shown[0].id) : field.current && leave(field.current))}
        />
      )}
      {count ? (
        <IconButton
          icon="trash"
          name="Delete the ticked books"
          data-act="delete"
          onClick={() => setAsking(true)}
        >
          <b className="count">{count}</b>
        </IconButton>
      ) : null}
      {ticked ? <IconButton icon="all" name="Tick all" onClick={tickAll} /> : null}
      {books.some((b) => b.canEdit) ? (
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
      title={`${books.length} ${books.length === 1 ? "book" : "books"}`}
      titleHidden={!ticked}
      tools={tools}
      back="now-btn"
    >
      {asking && count ? (
        <Ask
          sure="Delete them, for everyone"
          keep="Keep them"
          count={count}
          onYes={() => act().removeBooks([...ticked!])}
          onNo={() => {
            setAsking(false);
            several.current?.focus();
          }}
        >
          Everyone loses {count === 1 ? "this book" : "these books"}. Notes in{" "}
          {count === 1 ? "it" : "them"} can no longer be reached.
        </Ask>
      ) : null}
      <ul className={ticked ? "rows books selecting" : "rows books"}>
        {shown.map((book) => (
          <Row
            key={book.id}
            book={book}
            here={book.id === here}
            ticked={ticked ? ticked.has(book.id) : null}
            onTap={() => (ticked ? tick(book) : go(book.id))}
          />
        ))}
      </ul>
    </Panel>
  );
}

type RowProps = {
  book: BookRow;
  here: boolean;
  /** null: nothing is ticked now */
  ticked: boolean | null;
  onTap: () => void;
};

function Row({ book, here, ticked, onTap }: RowProps) {
  const row = useRef<HTMLLIElement>(null);
  const { spine } = book;

  // (the book you are at, once: when the list opens)
  useLayoutEffect(() => {
    if (row.current?.querySelector(".here")) row.current.scrollIntoView({ block: "center" });
  }, []);

  return (
    <li ref={row} className={ticked ? "picked" : undefined}>
      <button
        type="button"
        data-id={book.id}
        className={here ? "here" : undefined}
        aria-current={here || undefined}
        aria-pressed={ticked ?? undefined}
        aria-disabled={(ticked !== null && !book.canEdit) || undefined}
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
          {book.author ? <small>{book.author}</small> : null}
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
    </li>
  );
}
