import { type PointerEvent, useLayoutEffect } from "react";

import { AccountControl } from "@/components/account-menu";
import { Icon, IconButton } from "@/components/icon";
import { readingLabel } from "@/components/reading-label";
import { act, engineState } from "@/engine/events.ts";
import { useEngine } from "@/hooks/use-engine";
import { narrow, useNarrow, usePhoneShelf } from "@/hooks/use-phone-shelf";

/** The bar over the shelf and over an open book. */
export function TopBar() {
  const { ready, reading, consulting } = useEngine((s) => ({
    ready: s.ready,
    reading: s.mode === "reading",
    consulting: s.consulting,
  }));

  const phone = usePhoneShelf();
  // (over a book there is no room for it on a phone: "Look up" leads to them)
  const compact = useNarrow() && reading;
  const small = compact && !consulting;
  useLayoutEffect(() => {
    if (reading) return;
    function rotate() {
      const focused = document.activeElement?.closest("#bar button, #bar a")?.id;
      const { menu } = engineState.get();
      if (menu === "more-menu" || menu === "shelves-menu") act().toggleMenu(null);
      if (!focused && menu !== "more-menu" && menu !== "shelves-menu") return;
      requestAnimationFrame(() => {
        if (document.activeElement !== document.body) return;
        const same = focused && document.getElementById(focused);
        const other =
          focused === "light-btn" || focused === "settings-btn" ? "more-btn" : "now-btn";
        (same || document.getElementById(other))?.focus({ preventScroll: true });
      });
    }
    narrow.addEventListener("change", rotate);
    return () => narrow.removeEventListener("change", rotate);
  }, [reading]);
  if (phone) return <PhoneShelf ready={ready} />;

  // (over a book the bar fades: not while the mouse is on it, or a finger holds a button)
  function hold(event: PointerEvent) {
    if (ready && event.pointerType === "mouse") act().holdBar(true);
  }
  const touch = () => ready && act().touchBar();

  return (
    <header
      id="bar"
      onPointerDown={touch}
      onFocus={touch}
      onPointerOver={hold}
      onPointerLeave={() => ready && act().holdBar(false)}
    >
      <div className="cap">
        {reading ? (
          <IconButton
            id="rb-close"
            icon="left"
            name="Back to the shelf"
            onClick={() => act().closeBook()}
          />
        ) : null}
        <FindButtons reading={reading} consulting={consulting} />
        {small ? null : <DictionariesButton ready={ready} />}
        {reading ? null : <ArrangeButton />}
      </div>
      <BarName />
      {reading ? null : <BookActions />}
      <div className="cap">
        {reading && !consulting ? <BookmarkButton /> : null}
        {reading && !consulting ? <DetailsButton /> : null}
        <LightButton ready={ready} />
        {reading ? null : <AddButton ready={ready} />}
        {compact ? null : <SettingsButton ready={ready} />}
        <AccountControl />
      </div>
    </header>
  );
}

/** Is there no book to do something with, or were they not counted yet? */
const useNoBooks = () => useEngine((s) => !s.count);

function PhoneShelf({ ready }: { ready: boolean }) {
  const { name, panel, menu } = useEngine((s) => ({ name: s.name, panel: s.panel, menu: s.menu }));
  const none = useNoBooks();

  return (
    <header id="bar" className="phone-shelf">
      {!none ? (
        <button
          type="button"
          id="bar-name"
          aria-haspopup="menu"
          aria-expanded={menu === "shelves-menu"}
          onClick={() => act().toggleMenu("shelves-menu")}
        >
          <Icon name="shelf" />
          <span>{name || "All books"}</span>
          <Icon name="down" />
        </button>
      ) : null}
      <AccountControl />
      <BookActions />
      <nav className="shelf-tools" aria-label="Library">
        <IconButton
          id="now-btn"
          icon="loupe"
          name="Books"
          aria-pressed={panel === "index"}
          disabled={none}
          onClick={() => act().toggleContents()}
        >
          Books
        </IconButton>
        <ArrangeButton labelled />
        <AddButton ready={ready} labelled />
        <IconButton
          id="more-btn"
          icon="index"
          name="More"
          aria-haspopup="menu"
          aria-expanded={menu === "more-menu"}
          disabled={!ready}
          onClick={() => act().toggleMenu("more-menu")}
        >
          More
        </IconButton>
      </nav>
    </header>
  );
}

function FindButtons({ reading, consulting }: { reading: boolean; consulting: boolean }) {
  const none = useNoBooks();
  const open = useEngine((s) => s.panel === "index" || s.panel === "book");
  if (!reading)
    return (
      <IconButton
        id="now-btn"
        icon="loupe"
        name="Search books"
        aria-keyshortcuts="/"
        aria-pressed={open}
        disabled={none}
        onClick={() => (open ? act().closePanel() : act().search())}
      >
        <span>Search books</span>
        <kbd>/</kbd>
      </IconButton>
    );

  return (
    <>
      {consulting ? null : (
        <IconButton
          id="now-btn"
          icon="index"
          name="Contents and notes"
          aria-pressed={open}
          disabled={none}
          onClick={() => act().toggleContents()}
        />
      )}
      <IconButton
        id="find-btn"
        icon="loupe"
        name={consulting ? "Search in this dictionary" : "Search in this book"}
        disabled={none && !consulting}
        onClick={() => act().search()}
      />
    </>
  );
}

function DictionariesButton({ ready }: { ready: boolean }) {
  const open = useEngine((s) => s.panel === "dictionaries");

  return (
    <IconButton
      id="dict-btn"
      icon="book"
      name="Dictionaries"
      aria-pressed={open}
      disabled={!ready}
      onClick={() => act().openDictionaries()}
    />
  );
}

function ArrangeButton({ labelled = false }: { labelled?: boolean }) {
  const none = useNoBooks();
  const label = useEngine((s) => s.arrangement.label);
  const open = useEngine((s) => s.menu === "arrange-pop");

  return (
    <IconButton
      id="sort-btn"
      icon="arrange"
      name={`Arrange the shelf: ${label.toLowerCase()}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      disabled={none}
      onClick={() => act().toggleMenu("arrange-pop")}
    >
      {labelled ? "Arrange" : null}
    </IconButton>
  );
}

/** The open book, or the shelf of the bookcase that you are at. */
function BarName() {
  const name = useEngine((s) => (s.finder ? "" : s.name));
  if (!name) return null;

  return (
    <button type="button" id="bar-name" onClick={() => act().openName()}>
      <span>{name}</span>
    </button>
  );
}

function BookmarkButton() {
  const on = useEngine((s) => s.bookmarked);

  return (
    <IconButton
      id="rb-bookmark"
      icon="flag"
      name="Bookmark"
      aria-pressed={on}
      onClick={() => act().toggleBookmark()}
    />
  );
}

function BookActions() {
  const book = useEngine((s) => (s.count ? s.shelfBook : null));
  if (!book) return null;
  const name = readingLabel(book.at);
  return (
    <div id="book-actions">
      <button
        type="button"
        className="btn main"
        id="read-btn"
        title={name}
        onClick={() => act().openAt(book.id)}
      >
        {book.at ? (
          <>
            <span className="long">{book.at.length > 4 ? "Continue reading" : name}</span>
            <span className="short">Continue reading</span>
          </>
        ) : (
          name
        )}
      </button>
      <DetailsButton labelled />
    </div>
  );
}

function DetailsButton({ labelled = false }: { labelled?: boolean }) {
  const none = useNoBooks();
  const open = useEngine((s) => s.panel === "details");

  return (
    <IconButton
      id="details-btn"
      icon="info"
      name="About this book"
      aria-pressed={open}
      disabled={none}
      onClick={() => act().toggleDetails()}
    >
      {labelled ? "About" : null}
    </IconButton>
  );
}

function LightButton({ ready }: { ready: boolean }) {
  const { on, time, name } = useEngine((s) => s.light);
  const open = useEngine((s) => s.menu === "light-pop");

  return (
    <button
      type="button"
      className="ib"
      id="light-btn"
      data-on={on}
      aria-label={name}
      title={name}
      aria-haspopup="dialog"
      aria-expanded={open}
      disabled={!ready}
      onClick={() => act().toggleMenu("light-pop")}
    >
      <Icon name="lamp" />
      <span id="light-time">{time}</span>
    </button>
  );
}

function AddButton({ ready, labelled = false }: { ready: boolean; labelled?: boolean }) {
  const open = useEngine((s) => s.menu === "add-menu");

  return (
    <IconButton
      id="add-btn"
      icon="plus"
      name="Add books"
      aria-haspopup="menu"
      aria-expanded={open}
      disabled={!ready}
      onClick={() => act().toggleMenu("add-menu")}
    >
      {labelled ? "Add" : null}
    </IconButton>
  );
}

function SettingsButton({ ready }: { ready: boolean }) {
  const open = useEngine((s) => s.panel === "settings");

  return (
    <IconButton
      id="settings-btn"
      icon="settings"
      name="Settings"
      aria-pressed={open}
      disabled={!ready}
      onClick={() => act().toggleSettings()}
    />
  );
}
