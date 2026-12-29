import { useRef } from "react";

import { IconButton } from "@/components/icon";
import type { LexiconView } from "@/engine/dictionaries.ts";
import { act } from "@/engine/events.ts";
import type { ScreenBox } from "@/engine/place.ts";
import { useEngine } from "@/hooks/use-engine";
import { useSpot } from "@/hooks/use-spot";

/** At the foot of the part of the screen that the dictionary has. */
export function standIn(el: HTMLElement, box: ScreenBox) {
  const left = (box.l + box.r - el.offsetWidth) / 2;
  el.style.left = `${Math.round(Math.max(8, left))}px`;
  el.style.top = `${Math.round(box.b - el.offsetHeight - 14)}px`;
}

/** The few things over an open dictionary: the word before, words of the same form, other dictionaries. */
export function DictionaryBar() {
  const { lexicon, busy } = useEngine((s) => ({
    lexicon: s.lexicon,
    busy: !!s.choice || !!s.picked,
  }));
  if (!lexicon || busy) return null;
  const { words, back, others, alone } = lexicon;
  if (alone && !back && words.length < 2) return null; // (the bar above has the rest)
  return <Bar {...lexicon} others={others} />;
}

function Bar({ label, words, at, back, others, alone }: LexiconView) {
  const box = useRef<HTMLDivElement>(null);
  useSpot(box, "lexicon", standIn, `${words.join()} ${back} ${others}`);

  return (
    <div ref={box} className="pop" id="dictionary-bar" role="group" aria-label={label}>
      {back ? (
        <IconButton
          icon="left"
          name="The word before"
          data-act="back"
          onClick={() => act().wordBefore()}
        />
      ) : null}
      {words.length > 1
        ? words.map((word, i) => (
            <button
              // oxlint-disable-next-line react/no-array-index-key -- two entries can be the same word
              key={i}
              type="button"
              className="say"
              aria-pressed={i === at}
              onClick={() => act().otherWord(i)}
            >
              {word}
            </button>
          ))
        : null}
      {others ? (
        <IconButton
          icon="book"
          name="Other dictionaries"
          data-act="others"
          onClick={() => act().otherDictionaries()}
        />
      ) : null}
      {alone ? null : (
        <IconButton
          icon="close"
          name="Put the dictionary away"
          data-act="away"
          onClick={() => act().putDictionaryAway()}
        />
      )}
    </div>
  );
}
