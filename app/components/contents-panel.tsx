import {
  type CSSProperties,
  type MouseEvent,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { Icon, IconButton } from "@/components/icon";
import { Outline } from "@/components/outline";
import { Panel } from "@/components/panel";
import { Search } from "@/components/search";
import { SignInLink } from "@/components/sign-in-prompt";
import { type Tab, Tabs } from "@/components/tabs";
import { TextField } from "@/components/text-field";
import { NoteWords } from "@/components/typed-note";
import { AT_ONCE } from "@/engine/contents.ts";
import { act } from "@/engine/events.ts";
import type { BookPart, ContentsView, FindsView, NoteRow } from "@/engine/views.ts";
import { useAccount } from "@/hooks/use-account";
import { useEngine } from "@/hooks/use-engine";
import { leave } from "@/hooks/use-focus-inside";
import { useHung } from "@/hooks/use-hung";

const WAIT = 90; // ms after a key, before the book is searched

const PARTS: Tab<BookPart>[] = [
  { key: "contents", name: "Contents" },
  { key: "pages", name: "Pages" },
  { key: "notes", short: "Notes", name: "Your notes" },
];

/** The open book's own panel: a search through its words, its contents, its pages, and your notes in it. */
export function ContentsPanel() {
  const contents = useEngine((s) => s.contents);
  if (!contents) return null;
  return <Contents key={contents.visit} contents={contents} />;
}

function Contents({ contents }: { contents: ContentsView }) {
  const { title, part, outline, here, dictionary } = contents;
  const { finds, searched } = useEngine((s) => ({ finds: s.finds, searched: s.searched }));
  const field = useRef<HTMLInputElement>(null);

  // (after the panel itself took the focus: whoever asked to search types here)
  useLayoutEffect(() => {
    if (!searched) return;
    field.current?.focus();
    field.current?.select();
  }, [searched]);

  const found = finds && (finds.count || finds.ready) ? finds.count : null;

  return (
    <Panel
      side="left"
      label={title}
      title={title}
      titleHidden
      tools={
        <FindField
          key={searched}
          ref={field}
          query={contents.query}
          found={found}
          dictionary={dictionary}
        />
      }
      back="now-btn"
    >
      {finds ? (
        <Finds finds={finds} />
      ) : dictionary ? null : (
        <div id="contents">
          <div className="contents-nav">
            <Tabs
              label={title}
              tabs={outline.length ? PARTS : PARTS.slice(1)}
              tab={part}
              onPick={(next) => act().showPart(next)}
            />
            <button
              type="button"
              className="btn"
              data-act="all"
              aria-label="All books"
              title="All books"
              onClick={() => act().openIndex()}
            >
              <Icon name="shelf" /> All books
            </button>
          </div>
          {part === "contents" ? <Chapters rows={outline} here={here} /> : null}
          {part === "pages" ? <Pages contents={contents} /> : null}
          {part === "notes" ? <Notes /> : null}
        </div>
      )}
    </Panel>
  );
}

type FindFieldProps = {
  ref: RefObject<HTMLInputElement | null>;
  query: string;
  found: number | null;
  dictionary: boolean;
};

function FindField({ ref, query, found, dictionary }: FindFieldProps) {
  const [words, setWords] = useState(query);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(wait.current), []);

  function change(next: string) {
    setWords(next);
    clearTimeout(wait.current);
    wait.current = setTimeout(() => act().lookFor(next), WAIT);
  }

  return (
    <Search
      ref={ref}
      id="f-q"
      label={dictionary ? "Search in this dictionary" : "Search in this book"}
      value={words}
      found={found}
      onChange={change}
      onEnter={() => {
        clearTimeout(wait.current);
        act().goOn(words);
      }}
    />
  );
}

/** When it comes, the row that you are at is in view. */
function useHereInView(box: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    box.current?.querySelector(".here")?.scrollIntoView({ block: "center" });
  }, [box]);
}

function Chapters({ rows, here }: { rows: ContentsView["outline"]; here: number }) {
  const box = useRef<HTMLDivElement>(null);
  useHereInView(box);

  return (
    <div ref={box} data-pane="contents">
      <Outline rows={rows} here={here} onGo={(page) => act().goToPage(page)} />
    </div>
  );
}

// ------------------------------------------------------------------ what was found
/** The finds, each in the words around it. The list opens at your place, and is laid out as far as it is scrolled. */
function Finds({ finds }: { finds: FindsView }) {
  const { run, place, count, ready, done, wordless, from, more, rows } = finds;
  const list = useRef<HTMLUListElement>(null);
  const end = useRef<HTMLElement>(null);
  const high = useRef<number | null>(null);
  const bodyOf = () => list.current?.closest(".panel-body");

  useLayoutEffect(() => {
    bodyOf()?.scrollTo(0, 0);
    if (place > 2) list.current?.querySelector(`[data-find="${place}"]`)?.scrollIntoView();
  }, [run, place]);

  // (rows came before the first one: what you look at stays where it is)
  useLayoutEffect(() => {
    const body = bodyOf();
    if (body && high.current !== null) body.scrollTop += list.current!.scrollHeight - high.current;
    high.current = null;
  }, [from]);

  // (watched anew after each time, or an end that is still in view would say nothing)
  useEffect(() => {
    if (!more || !end.current) return;
    const eye = new IntersectionObserver(
      (all) => all.some((x) => x.isIntersecting) && act().moreFinds("after"),
      { root: bodyOf(), rootMargin: "400px" },
    );
    eye.observe(end.current);
    return () => eye.disconnect();
  }, [more, rows.length]);

  function showBefore(event: MouseEvent) {
    if (from <= AT_ONCE) leave(event.currentTarget); // (they are the first ones: the button goes)
    high.current = list.current?.scrollHeight ?? null;
    act().moreFinds("before");
  }

  return (
    <>
      {ready ? null : (
        <div className="meter" id="f-way">
          <i style={{ width: `${done}%` }} />
        </div>
      )}
      <div id="f-finds">
        {!count && wordless ? (
          <p className="quiet">This scan has pictures of its pages, but no words to search.</p>
        ) : null}
        {from ? (
          <IconButton className="btn more" icon="up" name="The ones before" onClick={showBefore} />
        ) : null}
        <ul ref={list} className="rows finds">
          {rows.map(({ at, here, before, words, after, label }) => (
            <li key={at}>
              <button
                type="button"
                data-find={at}
                className={here ? "here" : undefined}
                aria-current={here || undefined}
                onClick={() => act().goToFind(at)}
              >
                <span className="w">
                  {before ? `… ${before}` : ""}
                  <b>{words}</b>
                  {after}
                </span>
                <span className="n">{label}</span>
              </button>
            </li>
          ))}
        </ul>
        <i ref={end} className="end" />
      </div>
    </>
  );
}

// ------------------------------------------------------------------ pages, by their looks
/** A small picture of each page, drawn once it comes into view. */
function Pages({ contents: { pages, loaded, shape } }: { contents: ContentsView }) {
  const box = useRef<HTMLDivElement>(null);
  useHereInView(box);

  useEffect(() => {
    const at = box.current;
    if (!at) return;
    const seen = new Set<number>();
    const eye = new IntersectionObserver(
      (all) => {
        for (const { target, isIntersecting } of all) {
          const page = Number((target as HTMLElement).dataset.page);
          if (!isIntersecting) {
            seen.delete(page);
            continue;
          }
          seen.add(page);
          void act()
            .thumb(page)
            .then((url) => {
              if (!url) return;
              const sheet = target.firstElementChild as HTMLElement;
              sheet.style.backgroundImage = `url(${url})`;
              eye.unobserve(target);
            });
        }
        act().keepThumbs(seen);
      },
      { root: at.closest(".panel-body"), rootMargin: "250px" },
    );
    for (const page of at.children) eye.observe(page);
    return () => {
      eye.disconnect();
      act().keepThumbs(new Set());
    };
  }, [pages.length, loaded]); // (those asked for before the PDF was here have not come)

  return (
    <div data-pane="pages">
      <div ref={box} className="thumbs" style={{ "--shape": shape } as CSSProperties}>
        {pages.map(({ page, label, here, flagged }) => (
          <button
            key={page}
            type="button"
            data-page={page}
            className={here ? "here" : undefined}
            aria-current={here || undefined}
            aria-label={`Page ${label}`}
            onClick={() => act().goToPage(page)}
          >
            <i className={flagged ? "flagged" : undefined} />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ what you marked and wrote
function EmptyNotes() {
  const account = useAccount();
  const state = useEngine((s) => s.contents?.notesState);
  const signedOut = useEngine((s) => s.notes.signedOut);
  const guest = account.state === "out" || signedOut;
  return (
    <div data-pane="notes" className="empty-notes" role="status">
      <div className="none" aria-hidden="true">
        <Icon name="flag" />
        <Icon name="mark" />
      </div>
      {guest ? (
        <>
          <h3>{signedOut ? "Sign in again" : "No notes yet"}</h3>
          <p>Sign in to keep bookmarks, highlights and notes. Only you can see them.</p>
          <SignInLink className="btn main">Sign in</SignInLink>
        </>
      ) : state === "failed" || account.state === "unknown" ? (
        <p>Your notes could not be loaded yet. Folio will try again.</p>
      ) : state !== "ready" || account.state === "asking" ? (
        <p>Loading your notes…</p>
      ) : (
        <>
          <h3>No notes yet</h3>
          <p>Select words and choose Add Post-it. Your bookmarks and highlights appear here too.</p>
        </>
      )}
    </div>
  );
}

function Notes() {
  const rows = useEngine((s) => s.written) ?? [];
  const lit = rows.some((row) => row.kind !== "flag" && row.words);

  if (!rows.length) return <EmptyNotes />;

  return (
    <div data-pane="notes">
      {lit ? (
        <div className="line" style={{ justifyContent: "flex-end" }}>
          <IconButton
            icon="copy"
            name="Copy the words"
            data-act="copy-notes"
            onClick={() => act().copyNotes()}
          />
        </div>
      ) : null}
      <ul className="rows notes">
        {rows.map((row) =>
          row.kind === "flag" ? (
            <Bookmark key={row.key} row={row} />
          ) : row.kind === "typed" ? (
            <Typed key={row.key} row={row} />
          ) : (
            <Marked key={row.key} row={row} />
          ),
        )}
      </ul>
    </div>
  );
}

/** A bookmark, with a name if you give it one. */
function Bookmark({ row }: { row: Extract<NoteRow, { kind: "flag" }> }) {
  const { spread, name, hint, page, label } = row;

  return (
    <li className="flag">
      <i />
      <TextField
        data-flag={spread}
        aria-label={`The name of the bookmark on page ${label}`}
        placeholder={hint}
        value={name}
        onSave={(value) => act().nameBookmark(spread, value)}
      />
      <button
        type="button"
        className="n"
        data-page={page}
        aria-label={`Go to page ${label}`}
        onClick={() => act().goToPage(page)}
      >
        {label}
      </button>
    </li>
  );
}

/** Highlighted words, or a look at what was written. */
function Marked({ row }: { row: Extract<NoteRow, { kind: "mark" }> }) {
  const { page, label, colour, lined, words, scrap } = row;

  return (
    <li>
      <button
        type="button"
        data-page={page}
        style={colour ? ({ "--c": colour } as CSSProperties) : undefined}
        aria-label={words ? undefined : `Your marks on page ${label}`}
        onClick={() => act().goToPage(page)}
      >
        {scrap ? (
          <Scrap canvas={scrap} />
        ) : (
          <span className={lined ? "w lit lined" : "w lit"}>
            {words ? <mark>{words}</mark> : null}
          </span>
        )}
        <span className="n">{label}</span>
      </button>
    </li>
  );
}

/** A typed note, on a paper of its colour if it is a post-it. */
function Typed({ row }: { row: Extract<NoteRow, { kind: "typed" }> }) {
  const { key, page, label, colour, words } = row;

  return (
    <li>
      <button
        type="button"
        data-page={page}
        style={colour ? ({ "--c": colour } as CSSProperties) : undefined}
        onClick={() => act().openTyped(key)}
      >
        <span className={colour ? "typed paper" : "typed"} data-hand={row.hand || undefined}>
          <NoteWords text={words} styles={row} />
        </span>
        <span className="n">{label}</span>
      </button>
    </li>
  );
}

const Scrap = ({ canvas }: { canvas: HTMLCanvasElement }) => (
  <span className="hung" ref={useHung(canvas)} />
);
