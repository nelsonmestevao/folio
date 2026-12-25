import { useRef, useState } from "react";

import { IconButton } from "@/components/icon";
import { RadioGroup } from "@/components/radio-group";
import { Slider } from "@/components/slider";
import { fullSettings, GSM_RANGE, PAPER_ORDER, PAPER_TYPES } from "@/engine/paper.ts";
import { SKIN_TILES, tileOf } from "@/engine/pictures.ts";
import type { PaperChoice } from "@/engine/types.ts";

/** What a slider sets about a paper. */
const KNOBS = [
  ["gsm", "Weight"],
  ["surface", "Tooth"],
  ["sheen", "Sheen"],
  ["shade", "Shade"],
  ["age", "Age"],
  ["wear", "Wear"],
] as const;
type Knob = (typeof KNOBS)[number][0];

// (the weight goes along a logarithmic scale, the rest from 0 to 1)
const [LIGHT, HEAVY] = GSM_RANGE as [number, number];
const placeOf = (knob: Knob, value: number) =>
  knob === "gsm" ? Math.log(value / LIGHT) / Math.log(HEAVY / LIGHT) : value;
const valueAt = (knob: Knob, place: number) =>
  knob === "gsm"
    ? Math.round(LIGHT * Math.pow(HEAVY / LIGHT, place))
    : Math.round(place * 100) / 100;

const SNAP = 0.012;

function pictureOf(type: string) {
  const at = PAPER_ORDER.indexOf(type);
  if (at >= 0) return tileOf("papers", at, PAPER_ORDER.length);
  return {
    ...tileOf("skins", SKIN_TILES.indexOf(type), SKIN_TILES.length),
    backgroundSize: `${SKIN_TILES.length * 100}% auto`,
  };
}

type PaperEditorProps = {
  paper: PaperChoice;
  /** What the book's style is written on: offered too */
  sheet?: string | null;
  /** Not `final`: a slider still moves */
  onChange: (paper: PaperChoice, final: boolean) => void;
};

/** What a book, or every book, is printed on. */
export function PaperEditor({ paper, sheet, onChange }: PaperEditorProps) {
  const now = fullSettings(paper);
  const own = fullSettings({ type: now.type });
  const types = sheet && !PAPER_ORDER.includes(sheet) ? [sheet, ...PAPER_ORDER] : PAPER_ORDER;
  const asItCame = `${PAPER_TYPES[now.type]!.label} as it came`;
  // Where the slider was put: near the paper's own value it stands still a little, and must not be held there.
  const [put, setPut] = useState<{ knob: Knob; place: number } | null>(null);
  const last = useRef<PaperChoice | null>(null);

  /** Close to the paper's own value it falls into place, so that is easy to find again. */
  const snapped = (knob: Knob, place: number) =>
    Math.abs(place - placeOf(knob, own[knob])) < SNAP ? own[knob] : valueAt(knob, place);

  function slide(knob: Knob, place: number) {
    setPut({ knob, place });
    last.current = { ...now, [knob]: snapped(knob, place) };
    onChange(last.current, false);
  }
  function done() {
    if (last.current) onChange(last.current, true);
    last.current = null;
  }

  return (
    <>
      <RadioGroup
        className="papers"
        label="Paper"
        value={now.type}
        // Another sheet comes with its own weight, tooth, sheen and shade. The book's age and wear stay.
        onPick={(type) =>
          type !== now.type && onChange(fullSettings({ type, age: now.age, wear: now.wear }), true)
        }
        options={types.map((type) => ({
          value: type,
          children: (
            <>
              <span className="pic" style={pictureOf(type)} />
              <small>{PAPER_TYPES[type]!.label}</small>
            </>
          ),
        }))}
      >
        <IconButton
          icon="reset"
          name={asItCame}
          data-act="pe-reset"
          style={{ justifySelf: "center", alignSelf: "center" }}
          onClick={() => onChange(own, true)}
        />
      </RadioGroup>
      {KNOBS.map(([knob, name]) => {
        const still = put?.knob === knob && snapped(knob, put.place) === now[knob];
        return (
          <Slider
            key={knob}
            name={name}
            min={0}
            max={1}
            step={0.005}
            value={still ? put.place : placeOf(knob, now[knob])}
            own={placeOf(knob, own[knob])}
            from={<span>{name}</span>}
            to={<span data-v={knob}>{knob === "gsm" ? `${Math.round(now.gsm)} g` : ""}</span>}
            onSlide={(place) => slide(knob, place)}
            onDone={done}
          />
        );
      })}
    </>
  );
}
