import type { ReactNode } from "react";

import { Icon, IconButton } from "@/components/icon";
import { Popover } from "@/components/popover";
import { type Option, RadioGroup } from "@/components/radio-group";
import { Slider } from "@/components/slider";
import { act, type LightView, type RoomView } from "@/engine/events.ts";
import { MINUTES } from "@/engine/lamp.ts";
import { DIM, LIGHTS } from "@/engine/lighting.ts";
import type { LightId } from "@/engine/lights.ts";
import { BOARD_TILES, LIGHT_TILES, tileOf } from "@/engine/pictures.ts";
import { PLANK_STYLES } from "@/engine/shelfdeco.ts";
import { useEngine } from "@/hooks/use-engine";
import { usePhoneShelf } from "@/hooks/use-phone-shelf";

// what the brightness and the liveliness of a light are called: its wick, its flames …
const BRIGHT: Record<LightId, string> = {
  candle: "Brightness",
  oil: "Wick",
  desk: "Dimmer",
  fire: "Fire",
  sun: "Sun",
  rain: "Daylight",
};
const LIVELY: Partial<Record<LightId, string>> = {
  candle: "Flicker",
  oil: "Flicker",
  fire: "Flames",
  sun: "Breeze",
  rain: "Rain",
};
const DAYLONG =
  "linear-gradient(90deg,#f3a77c,#ffe9c4 22%,#fffdf4 46%,#ffe6ae 70%,#ff9c55 88%,#b8567a)";

/** A black body's colour at T kelvin, roughly (for the warmth slider's track). */
function glow(T: number) {
  const t = T / 100;
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * Math.pow(t - 60, -0.0755);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  const r = t <= 66 ? 255 : 329.7 * Math.pow(t - 60, -0.1332);
  return `rgb(${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v)))).join(",")})`;
}

/** The room: what light you read by, the wall, the board that the books stand on. */
export function RoomPanel() {
  const phone = usePhoneShelf();
  const room = useEngine((s) => s.room);

  return (
    <Popover id="light-pop" by={phone ? "more-btn" : "light-btn"} label="Light and room">
      {room ? <Room room={room} /> : null}
    </Popover>
  );
}

function Room({ room: { lights, light, daylight, dark, wall, walls, board } }: { room: RoomView }) {
  return (
    <>
      <div
        className={light ? "lights compact" : "lights"}
        id="lp-lights"
        role="group"
        aria-label="Lights"
      >
        {lights.map(({ id, on }, i) => (
          <button
            key={id}
            type="button"
            className="pic"
            data-light={id}
            aria-pressed={on}
            aria-label={LIGHTS[id].label}
            title={LIGHTS[id].label}
            style={tileOf("lights", i, LIGHT_TILES.length)}
            onClick={() => act().tapLight(id)}
          />
        ))}
      </div>
      <div id="lp-more">{light ? <Light key={light.id} light={light} /> : null}</div>
      <div className="line" id="lp-page">
        {/* (one that is on has its brightness among its settings; with none, there is the day's own) */}
        <div id="lp-day">
          {light ? (
            <Side light={light} />
          ) : (
            <Slider
              name="Daylight"
              min={DIM[0]}
              max={DIM[1]}
              step={0.02}
              value={daylight}
              from={<Icon name="dim" />}
              to={<Icon name="bright" />}
              onSlide={(value) => act().setDaylight(value)}
            />
          )}
        </div>
        <IconButton
          className={light ? "ib toggle labelled" : "ib toggle"}
          id="lp-dark"
          icon="moon"
          name="Dark pages"
          aria-pressed={dark}
          onClick={() => act().setDark(!dark)}
        >
          {light ? "Dark pages" : null}
        </IconButton>
      </div>
      <div className="room">
        <RadioGroup
          id="lp-wall"
          className="swatches"
          label="Wall"
          heading={<span className="quiet">Wall</span>}
          value={wall}
          onPick={(next) => act().setWall(next)}
          options={walls.map(({ key, label, bg }) => ({
            value: key,
            name: label,
            className: "dot",
            style: { background: bg },
          }))}
        />
        <RadioGroup
          id="lp-board"
          className="swatches s"
          label="Board"
          heading={<span className="quiet">Board</span>}
          value={board}
          options={BOARDS}
          onPick={(next) => act().setBoard(next)}
        />
      </div>
    </>
  );
}

const BOARDS: Option<string>[] = BOARD_TILES.map((key, i) => ({
  value: key,
  name: PLANK_STYLES.find((p) => p.key === key)?.label,
  className: "pic",
  style: tileOf("boards", i, BOARD_TILES.length),
}));

type Knob = "brightness" | "warmth" | "time" | "liveliness";
type KnobProps = {
  light: LightView;
  knob: Knob;
  range: readonly number[];
  step: number;
  name: string;
  track?: string;
  disabled?: boolean;
  from?: ReactNode;
  to?: ReactNode;
};

function LightKnob({ light, knob, range, ...props }: KnobProps) {
  const [min, max] = range as [number, number];
  return (
    <Slider
      {...props}
      from={props.from ?? <small className="quiet">{props.name}</small>}
      min={min}
      max={max}
      value={light[knob] ?? min}
      onSlide={(value) => act().setLight(light.id, knob, value)}
    />
  );
}

/** The settings of the light that burns. */
function Light({ light }: { light: LightView }) {
  const { id, clock, hour } = light;
  const { brightness, warmth, time, liveliness, timer } = LIGHTS[id];

  return (
    <>
      <div className="light-heading">
        <span>{LIGHTS[id].label}</span>
        {timer ? <span className="quiet">Timer · {light.minutes} min</span> : null}
      </div>
      <LightKnob light={light} knob="brightness" range={brightness} step={0.05} name={BRIGHT[id]} />
      {warmth ? (
        <LightKnob
          light={light}
          knob="warmth"
          range={warmth}
          step={25}
          name="Warmth"
          track={`linear-gradient(90deg,${glow(warmth[0])},color-mix(in srgb,${glow(warmth[1])},#fff 45%))`}
        />
      ) : null}
      {time ? (
        <LightKnob
          light={light}
          knob="time"
          range={time}
          step={0.25}
          name="Time of day"
          track={DAYLONG}
          disabled={clock}
          from={
            <IconButton
              icon="clock"
              name="Follow the clock"
              data-clock="1"
              aria-pressed={clock}
              onClick={() => act().followClock(id, !clock)}
            />
          }
          to={<span id="lp-time">{hour}</span>}
        />
      ) : null}
      {liveliness ? (
        <LightKnob
          light={light}
          knob="liveliness"
          range={liveliness}
          step={0.05}
          name={LIVELY[id] ?? "Flicker"}
        />
      ) : null}
      {timer ? <Candle light={light} /> : null}
    </>
  );
}

const BURNS = MINUTES.map((m) => ({
  value: String(m),
  name: `${m} minutes`,
  children: String(m),
}));

/** How long the candle burns, and what is left of it. */
function Candle({ light: { minutes, left } }: { light: LightView }) {
  return (
    <div className="line">
      <RadioGroup
        className="seg"
        label="Minutes"
        style={{ flex: 1 }}
        value={String(minutes)}
        options={BURNS}
        onPick={(next) => act().lightCandle(+next)}
      />
      <span
        id="lp-left"
        className="quiet"
        style={{ fontSize: 16, fontVariantNumeric: "tabular-nums" }}
      >
        {left}
      </span>
      <button
        type="button"
        className="btn"
        data-more="5"
        aria-label="Five more minutes"
        style={{ padding: "0 14px" }}
        onClick={() => act().addCandleTime(5)}
      >
        +5
      </button>
    </div>
  );
}

const SIDES: Option<"-1" | "1">[] = [
  { value: "-1", name: "On the left", children: <Icon name="lampLeft" /> },
  { value: "1", name: "On the right", children: <Icon name="lampRight" /> },
];

function Side({ light: { id, side } }: { light: LightView }) {
  return (
    <RadioGroup
      className="seg"
      label="Side"
      style={{ width: 112 }}
      value={side < 0 ? "-1" : "1"}
      options={SIDES}
      onPick={(next) => act().setLight(id, "side", +next)}
    />
  );
}
