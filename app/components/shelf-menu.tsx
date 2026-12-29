import { type FormEvent, useRef } from "react";

import { Icon, IconButton } from "@/components/icon";
import { Popover } from "@/components/popover";
import { RadioGroup } from "@/components/radio-group";
import { GROUPS, ORDERS } from "@/engine/arrange.ts";
import { act, type Arrangement } from "@/engine/events.ts";
import { useEngine } from "@/hooks/use-engine";

/** The two menus in the phone layout. */
export function MoreMenu() {
  const light = useEngine((s) => s.light);

  return (
    <Popover id="more-menu" by="more-btn" label="More" role="menu">
      <button
        type="button"
        role="menuitem"
        id="light-btn"
        data-on={light.on}
        onClick={() => act().toggleMenu("light-pop")}
      >
        <Icon name="lamp" /> Light and room <span id="light-time">{light.time}</span>
      </button>
      <button
        type="button"
        role="menuitem"
        id="settings-btn"
        onClick={() => act().toggleSettings()}
      >
        <Icon name="settings" /> Settings
      </button>
      <button type="button" role="menuitem" id="dict-btn" onClick={() => act().openDictionaries()}>
        <Icon name="book" /> Dictionaries
      </button>
    </Popover>
  );
}

export function ShelvesMenu() {
  const { name, shelves, group } = useEngine((s) => ({
    name: s.name,
    shelves: s.shelves,
    group: s.arrangement.group,
  }));

  return (
    <Popover id="shelves-menu" by="bar-name" label="Shelves" role="menu">
      {name ? (
        <button type="button" role="menuitem" onClick={() => act().openName()}>
          <Icon name="info" /> About this shelf
        </button>
      ) : null}
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          if (group === "shelves") {
            act().toggleMenu(null);
            act().setGroup("none");
          } else act().openIndex();
        }}
      >
        <Icon name="index" /> All books
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={() => {
          if (group !== "shelves") act().setGroup("shelves");
          act().toggleMenu("arrange-pop");
        }}
      >
        <Icon name="arrange" /> Manage shelves
      </button>
      {shelves.map((shelf) => (
        <button
          key={shelf.id}
          type="button"
          role="menuitem"
          onClick={() => {
            if (group !== "shelves") act().setGroup("shelves");
            act().openShelf(shelf.id);
          }}
        >
          <Icon name="shelf" />
          <span>{shelf.name}</span>
        </button>
      ))}
    </Popover>
  );
}

/** What the + in the bar offers. */
export function AddMenu() {
  const left = useEngine((s) => s.uploads.items.length);

  return (
    <Popover id="add-menu" by="add-btn" label="Add books" role="menu">
      <button type="button" role="menuitem" id="add-files" onClick={() => act().pickFiles()}>
        <Icon name="file" />
        Files
      </button>
      <button type="button" role="menuitem" id="add-folder-btn" onClick={() => act().pickFolder()}>
        <Icon name="folder" />A folder, as a shelf
      </button>
      {left ? (
        <button type="button" role="menuitem" id="add-uploads" onClick={() => act().openUploads()}>
          <Icon name="share" />
          Uploads
        </button>
      ) : null}
    </Popover>
  );
}

/** How the books stand: grouped, in which order, and on which of your own shelves. */
export function ArrangeMenu() {
  const arrangement = useEngine((s) => s.arrangement);

  return (
    <Popover id="arrange-pop" by="sort-btn" label="Arrange the shelf">
      <div className="cols">
        <RadioGroup
          id="ap-group"
          className="menu"
          label="Group"
          heading={<h3>Group</h3>}
          value={arrangement.group}
          onPick={(group) => act().setGroup(group)}
          options={GROUPS.map(({ key, label }) => ({
            value: key,
            children: (
              <>
                <Icon name="check" />
                <span>{label}</span>
              </>
            ),
          }))}
        />
        <OrderGroup arrangement={arrangement} />
      </div>
      {arrangement.group === "shelves" ? <OwnShelves /> : null}
    </Popover>
  );
}

/** The order. A tap on the one that is set turns it round, except in an order of your own. */
function OrderGroup({ arrangement: { order, reverse } }: { arrangement: Arrangement }) {
  return (
    <RadioGroup
      id="ap-order"
      className="menu"
      label="Order"
      heading={<h3>Order</h3>}
      value={order}
      onPick={(key) => act().setOrder(key)}
      options={ORDERS.map(({ key, label }) => {
        const turns = key === order && key !== "manual";
        return {
          value: key,
          name: turns ? `${label}${reverse ? ", reversed" : ""}: tap to turn round` : label,
          children: (
            <>
              <Icon name={!turns ? "check" : reverse ? "up" : "down"} />
              <span>{label}</span>
            </>
          ),
        };
      })}
    />
  );
}

function OwnShelves() {
  const shelves = useEngine((s) => s.shelves);

  return (
    <div id="ap-shelves">
      <ul className="rows" style={{ margin: 0 }}>
        {shelves.map(({ id, name, count }, i) => (
          <li key={id} className="line" style={{ gap: 0 }}>
            <button type="button" onClick={() => act().openShelf(id)}>
              <span>{name}</span>
              <span className="n">{count}</span>
            </button>
            {/* (not `disabled`: the one that you press must keep the focus) */}
            <IconButton
              icon="up"
              name={`${name}: up`}
              className="ib move"
              aria-disabled={i === 0}
              onClick={() => i > 0 && act().moveShelf(id, -1)}
            />
            <IconButton
              icon="down"
              name={`${name}: down`}
              className="ib move"
              aria-disabled={i === shelves.length - 1}
              onClick={() => i < shelves.length - 1 && act().moveShelf(id, 1)}
            />
          </li>
        ))}
      </ul>
      <NewShelf />
    </div>
  );
}

function NewShelf() {
  const field = useRef<HTMLInputElement>(null);

  function make(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const { current } = field;
    if (!current) return;
    if (current.value.trim()) act().createShelf(current.value);
    current.value = "";
    current.focus();
  }

  return (
    <form className="card with" onSubmit={make}>
      <input
        ref={field}
        id="ap-new-shelf"
        placeholder="New shelf"
        aria-label="Name of a new shelf"
        autoComplete="off"
        enterKeyHint="done"
        maxLength={40}
      />
      <IconButton icon="plus" name="Make the shelf" type="submit" />
    </form>
  );
}
