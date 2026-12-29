import { useLayoutEffect, useRef, useState } from "react";

import { Icon, IconButton } from "@/components/icon";
import { PAPER_DOTS } from "@/components/ink-tools";
import { RadioGroup } from "@/components/radio-group";
import { act, type EngineState } from "@/engine/events.ts";
import { placeLow, placeOver, type ScreenBox } from "@/engine/place.ts";
import { useEngine } from "@/hooks/use-engine";
import { narrow, useNarrow } from "@/hooks/use-phone-shelf";
import { useSpot } from "@/hooks/use-spot";

const sizes = (el: HTMLElement) =>
  [
    { width: el.offsetWidth, height: el.offsetHeight },
    { width: window.innerWidth, height: window.innerHeight },
  ] as const;

function put(el: HTMLElement, { left, top }: { left: number; top: number }) {
  el.style.left = `${left}px`;
  el.style.top = `${top}px`;
}

const standOver = (el: HTMLElement, box: ScreenBox) => put(el, placeOver(box, ...sizes(el)));

/** Over what it belongs to; on a phone low, over the tray. */
export function standBy(el: HTMLElement, box: ScreenBox) {
  if (!narrow.matches) return standOver(el, box);
  const floor = document.getElementById("tray")?.offsetTop ?? window.innerHeight;
  put(el, placeLow(box, ...sizes(el), floor));
}

/** What can be done with words that were picked up from a page. */
export function PickedWords() {
  const picked = useEngine((s) => (s.choice ? null : s.picked)); // (a question takes the place of the buttons)
  return picked ? <Tools {...picked} /> : null;
}

type Picked = NonNullable<EngineState["picked"]>;

function Tools({ first, word, lacks, alone, ...colours }: Picked) {
  const box = useRef<HTMLDivElement>(null);
  const phone = useNarrow();
  const [more, setMore] = useState(false);
  const inDictionary = !word && (lacks || alone);
  const shows = inDictionary
    ? "dictionary"
    : first
      ? "first"
      : phone
        ? more
          ? "more"
          : "marks"
        : "all";
  useSpot(box, "picked", standBy, shows);

  // (the button that was pressed went: by keyboard you go on from the one that takes you back)
  const turned = useRef(false);
  useLayoutEffect(() => {
    if (turned.current) box.current?.querySelector<HTMLElement>("[data-turn]")?.focus();
    turned.current = false;
  }, [more]);
  function turn(to: boolean) {
    turned.current = true;
    setMore(to);
  }

  return (
    <div ref={box} className="pop" id="picked" role="group" aria-label="These words">
      {shows === "first" ? (
        <>
          <p role="status">Tap the last word</p>
          <button type="button" className="say" data-act="word" onClick={() => act().keepWord()}>
            Just this word
          </button>
        </>
      ) : null}
      {shows === "marks" || shows === "all" ? <Marks {...colours} /> : null}
      {word && (shows === "marks" || shows === "all") ? (
        <button
          type="button"
          className="say"
          data-act="look-up"
          aria-label="Look up"
          title="Look up in a dictionary"
          onClick={() => act().lookUpPicked()}
        >
          <Icon name="book" />
          <span className="long">Look up</span>
        </button>
      ) : null}
      {shows === "dictionary" && lacks ? <p role="status">Not in this dictionary</p> : null}
      {shows === "dictionary" ? <Uses words={false} find={alone} /> : null}
      {shows === "marks" ? (
        <IconButton icon="more" name="More" data-turn="more" onClick={() => turn(true)} />
      ) : null}
      {shows === "more" ? (
        <IconButton icon="left" name="Back" data-turn="back" onClick={() => turn(false)} />
      ) : null}
      {shows === "more" || shows === "all" ? <Uses words={shows === "more"} /> : null}
    </div>
  );
}

function Marks({ paper, marker, line }: Pick<Picked, "paper" | "marker" | "line">) {
  return (
    <>
      <button
        type="button"
        className="say"
        data-mark="yellow"
        title={`Highlight, ${marker.name}`}
        onClick={() => act().markPicked()}
      >
        <i className="dot" style={{ background: marker.colour }} />
        Highlight
      </button>
      <button
        type="button"
        className="say"
        data-mark="under"
        title={`Underline, ${line.name}`}
        onClick={() => act().underlinePicked()}
      >
        <u className="sign" style={{ textDecorationColor: line.colour }}>
          U
        </u>
        Underline
      </button>
      <button
        type="button"
        className="say"
        data-act="post"
        style={{ fill: `rgb(${paper.join(",")})` }}
        onClick={() => act().postPicked()}
      >
        <Icon name="fold" />
        <span>
          <span className="long">Add </span>Post-it
        </span>
      </button>
    </>
  );
}

/** What leaves the page as it is. `words`: there is room to say so. */
function Uses({ words, find = true }: { words: boolean; find?: boolean }) {
  const look = words ? "say" : "ib";
  return (
    <>
      <IconButton
        className={look}
        icon="copy"
        name="Copy"
        data-act="copy"
        onClick={() => act().copyPicked()}
      >
        {words ? "Copy" : null}
      </IconButton>
      {find ? (
        <IconButton
          className={look}
          icon="loupe"
          name="Find in this book"
          data-act="find"
          onClick={() => act().findPicked()}
        >
          {words ? "Find" : null}
        </IconButton>
      ) : null}
    </>
  );
}

/** A line under words, with what can be done to it. It waits for a tap, and you can go on reading or marking. */
export function LineBar() {
  const line = useEngine((s) => s.line);
  return line ? <LineTools {...line} /> : null;
}

function LineTools({ colour, rgb }: NonNullable<EngineState["line"]>) {
  const box = useRef<HTMLDivElement>(null);
  const [dyes, setDyes] = useState(false);
  useSpot(box, "line", standBy, String(dyes));

  // (by keyboard you go on in the colours, and from Colour again)
  const turned = useRef(false);
  useLayoutEffect(() => {
    if (turned.current)
      box.current
        ?.querySelector<HTMLElement>(dyes ? "[aria-checked=true]" : "[data-turn]")
        ?.focus();
    turned.current = false;
  }, [dyes]);
  function turn(to: boolean) {
    turned.current = true;
    setDyes(to);
  }

  return (
    <div
      ref={box}
      className="pop"
      id="line-bar"
      role="group"
      aria-label="This line"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !dyes) return;
        event.stopPropagation();
        turn(false);
      }}
    >
      {dyes ? (
        <>
          <IconButton icon="left" name="Back" data-act="back" onClick={() => turn(false)} />
          <div onClick={(event) => (event.target as Element).closest(".dot") && turn(false)}>
            <RadioGroup
              className="inks"
              label="Colour"
              value={colour ?? undefined}
              options={PAPER_DOTS}
              onPick={(id) => act().dyeLine(id)}
            />
          </div>
        </>
      ) : (
        <>
          <button
            type="button"
            className="say"
            data-act="post"
            style={{ fill: `rgb(${rgb.join(",")})` }}
            onClick={() => act().postLine()}
          >
            <Icon name="fold" />
            Add Post-it
          </button>
          <button type="button" className="say" data-turn="dyes" onClick={() => turn(true)}>
            <i className="dot" style={{ background: `rgb(${rgb.join(",")})` }} />
            Colour
          </button>
          <IconButton
            icon="trash"
            name="Remove this line"
            data-act="remove"
            onClick={() => act().removeLine()}
          />
        </>
      )}
    </div>
  );
}

/** While a finger picks words up, the one under it is shown above it. */
export function CoveredWord() {
  const word = useEngine((s) => s.covered);
  return word ? <Glass word={word} /> : null;
}

function Glass({ word }: { word: string }) {
  const box = useRef<HTMLDivElement>(null);
  useSpot(box, "covered", standOver, word);

  return (
    <div ref={box} id="covered" aria-hidden="true">
      {word}
    </div>
  );
}
