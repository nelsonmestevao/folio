import type { PointerEvent } from "react";

import { AccountControl } from "@/components/account-menu";
import { Icon, IconButton } from "@/components/icon";
import { act } from "@/engine/events.ts";
import { useEngine } from "@/hooks/use-engine";

/** The bar over the shelf and over an open book. */
export function TopBar() {
  const { ready, reading } = useEngine((s) => ({ ready: s.ready, reading: s.mode === "reading" }));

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
        <FindButtons reading={reading} />
        {reading ? null : <ArrangeButton />}
      </div>
      <BarName />
      <div className="cap">
        {reading ? <BookmarkButton /> : null}
        <DetailsButton />
        <LightButton ready={ready} />
        {reading ? null : <AddButton ready={ready} />}
        <SettingsButton ready={ready} />
        <AccountControl />
      </div>
    </header>
  );
}

/** Is there no book to do something with, or were they not counted yet? */
const useNoBooks = () => useEngine((s) => !s.count);

function FindButtons({ reading }: { reading: boolean }) {
  const none = useNoBooks();
  const open = useEngine((s) => s.panel === "index" || s.panel === "book");

  return (
    <>
      <IconButton
        id="now-btn"
        icon="index"
        name={reading ? "Contents and notes" : "All books"}
        aria-pressed={open}
        disabled={none}
        onClick={() => act().toggleContents()}
      />
      <IconButton
        id="find-btn"
        icon="loupe"
        name={reading ? "Search in this book" : "Search your books"}
        disabled={none}
        onClick={() => act().search()}
      />
    </>
  );
}

function ArrangeButton() {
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
    />
  );
}

/** The open book, or the shelf of the bookcase that you are at. */
function BarName() {
  const name = useEngine((s) => (s.finding ? "" : s.name));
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

function DetailsButton() {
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
    />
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

function AddButton({ ready }: { ready: boolean }) {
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
    />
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
