import { useRef } from "react";

import { Confirm } from "@/components/confirm";
import { Icon, IconButton } from "@/components/icon";
import { NewShelfField } from "@/components/new-shelf-field";
import { Panel } from "@/components/panel";
import { TextField } from "@/components/text-field";
import { act } from "@/engine/events.ts";
import type { ShelfView } from "@/engine/views.ts";
import { useEngine } from "@/hooks/use-engine";

/** One of your shelves: its name, its sections, the books on it. Or a new one, for books that stand on none. */
export function ShelfPanel() {
  const shelf = useEngine((s) => s.shelf);
  if (!shelf) return null;

  return (
    <Panel
      key={shelf.id}
      side="right"
      label={shelf.name}
      title={shelf.name}
      back={shelf.id ? "bar-name" : "sort-btn"}
    >
      {shelf.id === null ? <FirstShelf /> : <OwnShelf id={shelf.id} shelf={shelf} />}
    </Panel>
  );
}

function FirstShelf() {
  const field = useRef<HTMLInputElement>(null);

  function make() {
    const name = field.current?.value.trim();
    if (name) act().startShelf(name);
    else field.current?.focus();
  }

  return (
    <div className="card with">
      <NewShelfField
        ref={field}
        id="f-new"
        label="Name of a new shelf"
        placeholder="New shelf"
        onMake={(name) => act().startShelf(name)}
      />
      <IconButton icon="plus" name="Make the shelf" data-act="create" onClick={make} />
    </div>
  );
}

function OwnShelf({ id, shelf: { name, sections, books } }: { id: string; shelf: ShelfView }) {
  return (
    <>
      <section>
        <div className="card">
          <TextField
            id="f-shelf-name"
            aria-label="The shelf's name"
            maxLength={40}
            value={name}
            onSave={(value) => act().renameShelf(id, value)}
          />
        </div>
      </section>
      {sections.length ? (
        <section>
          <h3>Sections</h3>
          <div className="card">
            {sections.map((section) => (
              <TextField
                key={section}
                aria-label="A section's name"
                placeholder="No section"
                maxLength={60}
                value={section}
                onSave={(value) => act().renameSection(id, section, value)}
              />
            ))}
          </div>
        </section>
      ) : null}
      <section>
        <ul className="rows checks">
          {books.map(({ id: book, title, on, other }) => (
            <li key={book}>
              <label>
                <input
                  type="checkbox"
                  data-id={book}
                  checked={on}
                  onChange={(event) => act().putOnShelf(book, event.target.checked ? id : null)}
                />
                <span className="tick" aria-hidden="true">
                  <Icon name="check" />
                </span>
                <span className="w">{title}</span>
                {other ? <span className="n">{other}</span> : null}
              </label>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <div className="confirm">
          <Confirm
            act="shelf"
            name="Remove the shelf; its books stay"
            sure="Remove the shelf"
            keep="Keep it"
            onYes={() => act().removeShelf(id)}
          />
        </div>
      </section>
    </>
  );
}
