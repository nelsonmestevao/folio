import {
  type CSSProperties,
  type KeyboardEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { Icon, IconButton } from "@/components/icon";
import { Search } from "@/components/search";
import { act, type BookRow } from "@/engine/events.ts";
import { useEngine } from "@/hooks/use-engine";
import { leftField, useFocusInside } from "@/hooks/use-focus-inside";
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
  const panel = useRef<HTMLElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const shown = useMemo(() => matching(books, query), [books, query]);
  const yours = shown.filter((b) => b.canEdit);
  const count = ticked?.size ?? 0;

  useFocusInside(panel, "now-btn", panel);
  useLayoutEffect(() => {
    if (searched) field.current?.focus();
  }, [searched]);

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.stopPropagation();
      if (!leftField(event)) act().closePanel();
      return;
    }
    // (they press what has the focus. While that is only the panel, they are the shelf's.)
    const press = event.key === "Enter" || event.key === " ";
    if (press && event.target !== event.currentTarget) event.stopPropagation();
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
    setTicked(next);
  }

  function tickAll() {
    const all = yours.map((b) => b.id);
    setTicked(new Set(all.length === count ? [] : all));
  }

  return (
    <aside
      ref={panel}
      id="book-list"
      className="panel"
      data-side="left"
      aria-label="All books"
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div className="panel-head">
        <h2 hidden={!ticked}>{`${books.length} ${books.length === 1 ? "book" : "books"}`}</h2>
        <div className="panel-tools">
          {ticked ? null : (
            <Search
              ref={field}
              id="f-books"
              label="Search your books"
              value={query}
              found={query.trim() ? shown.length : null}
              onChange={setQuery}
              onEnter={() => (shown[0] ? go(shown[0].id) : panel.current?.focus())}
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
              icon="select"
              name="Tick several"
              aria-pressed={!!ticked}
              onClick={() => {
                setTicked(ticked ? null : new Set());
                setAsking(false);
              }}
            />
          ) : null}
        </div>
        <IconButton icon="close" name="Close" onClick={() => act().closePanel()} />
      </div>
      <div className="panel-body">
        {asking && count ? (
          <ConfirmDelete
            count={count}
            onYes={() => act().removeBooks([...ticked!])}
            onNo={() => setAsking(false)}
          />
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
      </div>
    </aside>
  );
}

type ConfirmDeleteProps = { count: number; onYes: () => void; onNo: () => void };

function ConfirmDelete({ count, onYes, onNo }: ConfirmDeleteProps) {
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    row.current?.scrollIntoView({ block: "center" });
  }, []);

  return (
    <div ref={row} className="confirm" style={{ margin: "4px 0 12px" }}>
      <button
        type="button"
        className="btn red"
        aria-label="Delete them, for everyone"
        title="Delete them, for everyone"
        onClick={onYes}
      >
        <Icon name="trash" />
        <b className="count">{count}</b>
        <Icon name="check" />
      </button>
      <IconButton className="btn" icon="close" name="Keep them" onClick={onNo} />
    </div>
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
