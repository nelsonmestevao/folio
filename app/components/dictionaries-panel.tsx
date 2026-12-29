import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { DictionaryRow } from "@/components/dictionary-row";
import { Icon, IconButton } from "@/components/icon";
import { Panel } from "@/components/panel";
import { Search } from "@/components/search";
import type { DictionariesView } from "@/engine/dictionaries.ts";
import { act } from "@/engine/events.ts";
import { useAccount } from "@/hooks/use-account";
import { useEngine } from "@/hooks/use-engine";

const WAIT = 90; // ms after a key

/** Every dictionary there is, and a field to look a word up in those that the server has. */
export function DictionariesPanel() {
  const view = useEngine((s) => s.dictionaries);
  return view ? <Dictionaries view={view} /> : null;
}

function Dictionaries({ view }: { view: DictionariesView }) {
  const { query, entries, rows, more, state } = view;
  const [words, setWords] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined);
  const signedOut = useAccount().state === "out";
  useEffect(() => () => clearTimeout(wait.current), []);
  // (on a touch screen the keyboard would cover the list)
  useLayoutEffect(() => {
    if (matchMedia("(hover: hover)").matches) field.current?.focus();
  }, []);

  function change(next: string) {
    setWords(next);
    clearTimeout(wait.current);
    wait.current = setTimeout(() => act().lookInDictionaries(next), WAIT);
  }
  const first = entries.at(0);
  const several = new Set(entries.map((x) => x.dict)).size > 1;
  const none = state === "ready" && !entries.length && !rows.length;

  return (
    <Panel
      side="left"
      label="Dictionaries"
      title="Dictionaries"
      titleHidden
      back="dict-btn"
      tools={
        <Search
          ref={field}
          id="f-dictionary"
          label="Look up a word"
          value={words}
          found={null}
          onChange={change}
          onEnter={() => first && query === words && act().openEntry(first.dict, first.k)}
        />
      }
    >
      {state === "away" ? (
        <div className="no-books">
          <h3 role="status">The dictionaries could not be loaded</h3>
          <button
            type="button"
            className="btn main"
            onClick={() => act().lookInDictionaries(words)}
          >
            Try again
          </button>
        </div>
      ) : null}
      {none ? (
        <div className="no-books">
          <Icon name="loupe" />
          <h3 role="status">Nothing matches “{query.trim()}”</h3>
          <button
            type="button"
            className="btn main"
            onClick={() => {
              change("");
              field.current?.focus();
            }}
          >
            Show all dictionaries
          </button>
        </div>
      ) : null}
      {entries.length ? (
        <ul className="rows entries" aria-label="Words">
          {entries.map((x) => (
            <li key={`${x.dict} ${x.k}`}>
              <button type="button" onClick={() => act().openEntry(x.dict, x.k)}>
                <span>{x.word}</span>
                {several ? <small className="n">{x.label}</small> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {rows.length ? (
        <ul className="rows dictionaries" aria-label="Dictionaries">
          {rows.map((row) => (
            <li key={row.id}>
              <DictionaryRow
                row={row}
                signedOut={signedOut}
                onTap={() => act().takeDictionary(row.id)}
              />
              {row.first === null ? null : (
                <IconButton
                  icon="select"
                  name="Look words up in this one"
                  aria-pressed={row.first}
                  onClick={() => act().preferDictionary(row.id)}
                />
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {more ? (
        <button type="button" className="btn" onClick={() => act().moreDictionaries()}>
          Show more
        </button>
      ) : null}
    </Panel>
  );
}
