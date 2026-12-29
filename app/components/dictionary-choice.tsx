import { useRef } from "react";

import { standIn } from "@/components/dictionary-bar";
import { DictionaryRow } from "@/components/dictionary-row";
import { Icon, IconButton } from "@/components/icon";
import { standBy } from "@/components/picked-words";
import type { ChoiceView } from "@/engine/dictionaries.ts";
import { act } from "@/engine/events.ts";
import { useAccount } from "@/hooks/use-account";
import { useEngine } from "@/hooks/use-engine";
import { useFocusInside } from "@/hooks/use-focus-inside";
import { useSpot } from "@/hooks/use-spot";

/** Which dictionary is a word looked up in? It stands where the buttons were that asked. */
export function DictionaryChoice() {
  const { choice, picked } = useEngine((s) => ({ choice: s.choice, picked: !!s.picked }));
  if (!choice) return null;
  return <Choice key={choice.word} {...choice} picked={picked} />;
}

function Choice({ word, rows, now, picked }: ChoiceView & { picked: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const signedOut = useAccount().state === "out";
  useSpot(box, picked ? "picked" : "lexicon", picked ? standBy : standIn, String(rows.length));
  useFocusInside(box, "find-btn");

  return (
    <div
      ref={box}
      className="pop"
      id="dictionary-choice"
      role="group"
      aria-label={`Look up “${word}” in`}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        act().closeChoice();
      }}
    >
      <div className="head">
        <IconButton icon="left" name="Back" onClick={() => act().closeChoice()} />
        <h3>Look up “{word}” in</h3>
      </div>
      <ul className="rows dictionaries">
        {rows.map((row) => (
          <li key={row.id}>
            <DictionaryRow
              row={row}
              here={row.id === now}
              signedOut={signedOut}
              onTap={() => act().chooseDictionary(row.id)}
            />
          </li>
        ))}
      </ul>
      <button type="button" className="btn" onClick={() => act().openDictionaries()}>
        <Icon name="book" />
        All dictionaries
      </button>
    </div>
  );
}
