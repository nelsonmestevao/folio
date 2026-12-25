import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type CSSProperties, useCallback, useId } from "react";

import { Icon } from "@/components/icon";
import { type Option, RadioGroup } from "@/components/radio-group";
import { act } from "@/engine/events.ts";
import type { IconName } from "@/engine/icons.ts";
import {
  CURIOS,
  lookFor,
  type PageLook,
  START,
  STEPS,
  STYLES,
  TYPES,
} from "@/engine/type/styles.ts";
import type { TextAbout, TextChoice } from "@/engine/types.ts";
import { FACE_TILES, tileOf } from "@/engine/ui-pictures.ts";
import { useSettled } from "@/hooks/use-settled";
import { restyled, sampleChoice, tidy } from "@/lib/type-choice";

/** The styles, and for the old manners the year. */
const NAMES: Record<string, [name: string, year?: string] | undefined> = {
  novel: ["Novel"],
  essay: ["Essay"],
  modern: ["Modern"],
  classic: ["Classic"],
  study: ["Study"],
  antique: ["Antique"],
  roll: ["Papyrus roll", "c. 100"],
  minuscule: ["Minuscule", "c. 900"],
  eadui: ["English scribe", "c. 1020"],
  gutenberg: ["Gutenberg", "1455"],
  alcala: ["Alcalá", "1514"],
  oxford: ["Oxford", "1670"],
  fraktur: ["Fraktur", "c. 1900"],
  kurrent: ["Kurrent letter", "c. 1850"],
  school: ["School book", "c. 1920"],
  neue: ["New Typography", "1928"],
  typescript: ["Typescript", "c. 1950"],
  song: ["Song print", "c. 1100"],
  sutra: ["Gold on indigo", "c. 1100"],
  shanghai: ["Shanghai", "c. 1930"],
};
/** Each text gets the style that suits it. (No style has this name.) */
const BEST = "best";

type Step = keyof typeof START;
const SLIDERS: [step: Step, name: string, from: IconName, to: IconName][] = [
  ["size", "Size", "small", "large"],
  ["lead", "Space between lines", "tight", "airy"],
  ["wide", "Margins", "narrow", "broad"],
];

type TypeChoiceProps = {
  /** The text whose first page is shown */
  sampleId: number;
  choice: TextChoice;
  onChange: (choice: TextChoice) => void;
};

/** The first page of a text, set in one way. */
const sampleQuery = (id: number, choice: TextChoice) => ({
  queryKey: ["sample", id, choice] as const,
  queryFn: () => act().sample(id, choice),
  staleTime: Infinity,
  retry: false,
});

/** How texts are set as books: in which style, on small pictures of one's own first page, and what else can be changed. */
export function TypeChoice({ sampleId, choice, onChange }: TypeChoiceProps) {
  const title = useId();
  // (what the text is, and which style suits it best)
  const { data: best } = useQuery(sampleQuery(sampleId, {}));
  const style = choice.style ?? best?.style;
  const old = !!style && !STYLES[style];
  const suits = best?.about.suits ?? [];
  const change = (patch: TextChoice) => onChange(tidy({ ...choice, ...patch }));

  const picture = (id: string): Option<string> => {
    const [name, year] = id === BEST ? ["What suits it"] : (NAMES[id] ?? [id]);
    return {
      value: id,
      children: (
        <>
          <Sample id={sampleId} choice={sampleChoice(choice, id === BEST ? undefined : id)} />
          <small>
            {name}
            {year ? (
              <>
                <br />
                {year}
              </>
            ) : null}
          </small>
        </>
      ),
    };
  };

  return (
    <section className="setting" aria-labelledby={title}>
      <h3 id={title}>How your texts are set</h3>
      <p>Choose now: once a book is added, this can’t be changed.</p>
      <RadioGroup
        className="styles"
        label="Style"
        value={choice.style ?? BEST}
        onPick={(id) => onChange(restyled(choice, id === BEST ? undefined : id))}
        options={[BEST, ...Object.keys(STYLES), ...suits].map(picture)}
      />
      {old && CURIOS[style]?.easy ? (
        <Switch name="Easier to read" on={!!choice.easy} onTurn={(easy) => change({ easy })} />
      ) : null}
      {SLIDERS.map(([step, name, from, to]) => (
        <StepSlider
          key={step}
          step={step}
          name={name}
          from={from}
          to={to}
          value={choice[step] ?? START[step]}
          onChange={(value) => change({ [step]: value })}
        />
      ))}
      {choice.style && best && !old ? (
        <Manners about={best.about} choice={choice} onChange={change} />
      ) : null}
    </section>
  );
}

function Sample({ id, choice }: { id: number; choice: TextChoice }) {
  const settled = useSettled(JSON.stringify(choice));
  const { data } = useQuery({
    ...sampleQuery(id, JSON.parse(settled) as TextChoice),
    placeholderData: keepPreviousData, // (the last picture stays until the next is there)
  });
  const canvas = data?.canvas;
  // (the canvas is drawn by the engine: here it is only hung up)
  const hang = useCallback(
    (at: HTMLSpanElement | null) => at?.replaceChildren(...(canvas ? [canvas] : [])),
    [canvas],
  );

  return (
    <span
      ref={hang}
      className="pg"
      style={{ "--shape": data?.shape ?? "0.65", ...data?.under } as CSSProperties}
    />
  );
}

type StepSliderProps = {
  step: Step;
  name: string;
  from: IconName;
  to: IconName;
  value: number;
  onChange: (value: number) => void;
};

function StepSlider({ step, name, from, to, value, onChange }: StepSliderProps) {
  const last = STEPS[step] - 1;
  const own = `calc(13px + (100% - 26px) * ${(START[step] / last).toFixed(4)})`;

  return (
    <div className="sl">
      <Icon name={from} />
      <span className="tk">
        <input
          type="range"
          min={0}
          max={last}
          step={1}
          value={value}
          aria-label={name}
          title={name}
          style={{ "--v": (value / last).toFixed(4) } as CSSProperties}
          onChange={(event) => onChange(+event.target.value)}
        />
        <i style={{ left: own }} />
      </span>
      <Icon name={to} />
    </div>
  );
}

type MannersProps = {
  about: TextAbout;
  choice: TextChoice;
  onChange: (patch: TextChoice) => void;
};

/** What there is to change about a style of today: its typeface, and a few habits. */
function Manners({ about, choice, onChange }: MannersProps) {
  const han = about.suits.includes("song");
  const story = { lang: about.lang, greek: about.suits.includes("roll") ? 1 : 0, han };
  const look = lookFor(choice, story) as PageLook; // (a style of today is never one in columns)
  const habits: [key: keyof TextChoice, name: string, on: boolean, there: boolean][] = [
    ["even", "Even right edge", !!look.justify, !han],
    ["spaced", "Space between paragraphs", !!look.apart, true],
    ["endnotes", "Notes at the end", look.notes === "end", about.notes > 0],
    ["head", "Title on every page", look.head !== "folio" && look.head !== "none", true],
    ["hyphens", "Divide words", !!look.hyphens, !han],
  ];

  return (
    <>
      {han ? null : (
        <RadioGroup
          className="faces"
          label="Typeface"
          value={look.type}
          onPick={(type) => onChange({ type })}
          options={FACE_TILES.map((face, i) => ({
            value: face,
            children: (
              <>
                <i style={faceStyle(i)} />
                <small>{TYPES[face]!.name}</small>
              </>
            ),
          }))}
        />
      )}
      <details>
        <summary>
          <Icon name="right" />
          <span>Details</span>
        </summary>
        {habits.map(([key, name, on, there]) =>
          there ? (
            <Switch key={key} name={name} on={on} onTurn={(yes) => onChange({ [key]: yes })} />
          ) : null,
        )}
      </details>
    </>
  );
}

function faceStyle(i: number) {
  const { backgroundImage, backgroundSize, backgroundPosition } = tileOf(
    "faces",
    i,
    FACE_TILES.length,
  );
  return {
    "--m": backgroundImage,
    "--s": backgroundSize,
    "--at": backgroundPosition,
  } as CSSProperties;
}

function Switch({
  name,
  on,
  onTurn,
}: {
  name: string;
  on: boolean;
  onTurn: (on: boolean) => void;
}) {
  return (
    <div className="line">
      <span>{name}</span>
      <button
        type="button"
        className="switch"
        role="switch"
        aria-checked={on}
        aria-label={name}
        onClick={() => onTurn(!on)}
      />
    </div>
  );
}
