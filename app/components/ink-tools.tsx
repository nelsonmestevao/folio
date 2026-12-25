import { type ReactNode, useLayoutEffect, useRef } from "react";

import { Icon, IconButton } from "@/components/icon";
import { Popover } from "@/components/popover";
import { type Option, RadioGroup } from "@/components/radio-group";
import { Slider } from "@/components/slider";
import { act } from "@/engine/events.ts";
import {
  MARKER_COLORS,
  PEN_COLORS,
  PENCIL_COLORS,
  PENCIL_GRADES,
  RANGES,
  type Tool,
  type ToolKind,
  type ToolSettings,
  TYPE_COLORS,
} from "@/engine/ink.ts";
import { scribble, scribbleLead } from "@/engine/scribble.ts";
import { inkOf } from "@/engine/tools.ts";
import { useEngine } from "@/hooks/use-engine";

const NAMES = {
  pen: "Pen",
  pencil: "Pencil",
  marker: "Highlighter",
  type: "Typewriter",
  eraser: "Eraser",
};
const css = (rgb: number[], alpha = 1) => `rgba(${rgb.join(",")},${alpha})`;

type Settings = { tool: Tool; kind: ToolKind | "eraser"; settings: ToolSettings };

/** What can be set about a tool, shown on a scrap of printed paper, in its own ink. */
export function InkTools() {
  const { all, open, settings } = useEngine((s) => s.tools);
  const kind = all.find((x) => x.tool === open)?.kind;
  if (!open || !kind || !settings) return null;
  const its = { tool: open, kind, settings };

  return (
    <Popover id="ink-pop" by={`rb-${open}`} label={NAMES[kind]} over="tray" gap={26}>
      <Preview {...its} />
      {kind === "eraser" ? null : <Colours {...its} />}
      {kind === "pencil" ? <Leads {...its} /> : null}
      {kind === "type" ? <Papers {...its} /> : <Sliders {...its} kind={kind} />}
      {kind === "marker" ? <Tip {...its} /> : null}
    </Popover>
  );
}

function Preview({ tool, settings }: Settings) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (canvas.current) scribble(canvas.current, tool, 0.42, true);
  }, [tool, settings]);

  return <canvas ref={canvas} id="ip-preview" aria-hidden="true" />;
}

const Reset = ({ tool }: { tool: Tool }) => (
  <IconButton
    icon="reset"
    name="As it came"
    data-reset="1"
    style={{ minWidth: 40, height: 40 }}
    onClick={() => act().resetInk(tool)}
  />
);

const dot = (id: string, name: string, background: string) => ({
  value: id,
  name,
  className: "dot",
  style: { background },
});
/** The typewriter's inks, and the post-its it types on. */
export const RIBBON_DOTS = TYPE_COLORS.map((c) => dot(c.id, c.name, css(c.rgb)));
export const PAPER_DOTS = MARKER_COLORS.map((c) => dot(c.id, c.name, css(c.rgb)));

/** (Graphite takes its grey from the lead.) */
function coloursOf(kind: ToolKind, grade?: string): Option<string>[] {
  if (kind === "type") return RIBBON_DOTS;
  if (kind === "marker") return MARKER_COLORS.map((c) => dot(c.id, c.name, c.ui));
  if (kind === "pen") return PEN_COLORS.map((c) => dot(c.id, c.name, css(c.rgb)));
  const lead = PENCIL_GRADES.find((g) => g.id === grade) ?? PENCIL_GRADES[1]!;
  const grey = lead.rgb.map((v) => Math.round(v + (255 - v) * 0.18));
  return PENCIL_COLORS.map((c) => dot(c.id, c.name, css(c.rgb ?? grey)));
}

function Colours({ tool, kind, settings }: Settings) {
  return (
    <RadioGroup
      className="inks"
      label="Colour"
      value={settings.color}
      options={coloursOf(kind as ToolKind, settings.grade)}
      onPick={(color) => act().setInk(tool, "color", color)}
    >
      <Reset tool={tool} />
    </RadioGroup>
  );
}

function Papers({ tool, settings }: Settings) {
  return (
    <RadioGroup
      className="inks"
      label="Post-it"
      value={settings.paper}
      options={PAPER_DOTS}
      onPick={(paper) => act().setInk(tool, "paper", paper)}
    />
  );
}

function Leads({ settings }: Settings) {
  return (
    <RadioGroup
      className="leads"
      label="Lead"
      value={settings.grade}
      onPick={(grade) => act().setInk("pencil", "grade", grade)}
      options={PENCIL_GRADES.map(({ id, name }) => ({
        value: id,
        name,
        children: (
          <>
            <Lead grade={id} settings={settings} />
            {id}
          </>
        ),
      }))}
    />
  );
}

/** Each lead, as it writes. */
function Lead({ grade, settings: { color, size } }: { grade: string; settings: ToolSettings }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (canvas.current) scribbleLead(canvas.current, grade);
  }, [grade, color, size]);

  return <canvas ref={canvas} />;
}

type KnobProps = {
  its: Settings;
  knob: "size" | "opacity" | "pressure" | "smooth";
  name: string;
  range?: readonly number[];
  look?: "wedge";
  track?: string;
  from?: ReactNode;
  to?: ReactNode;
};

function Knob({ its: { tool, settings }, knob, range = [0, 1], ...props }: KnobProps) {
  const [min, max] = range as [number, number];
  return (
    <Slider
      {...props}
      min={min}
      max={max}
      step={0.05}
      value={settings[knob] ?? min}
      onSlide={(value) => act().setInk(tool, knob, value)}
    />
  );
}

function Sliders(its: Settings & { kind: keyof typeof RANGES }) {
  const { tool, kind } = its;
  const { size, opacity } = RANGES[kind];
  const rgb = inkOf(tool);
  const erases = kind === "eraser";

  return (
    <>
      <Knob
        its={its}
        knob="size"
        name="Thickness"
        range={size}
        look="wedge"
        to={erases ? <Reset tool={tool} /> : null}
      />
      {opacity ? (
        <Knob
          its={its}
          knob="opacity"
          name="Strength"
          range={opacity}
          track={`linear-gradient(90deg,${css(rgb, 0.25)},${css(rgb)})`}
        />
      ) : null}
      {erases ? null : (
        <>
          <Knob
            its={its}
            knob="pressure"
            name="How much it follows your pressure"
            from={<Icon name="press" />}
          />
          <Knob its={its} knob="smooth" name="Steadiness" from={<Icon name="steady" />} />
        </>
      )}
    </>
  );
}

const TIPS: Option<"chisel" | "round">[] = [
  { value: "chisel", name: "Chisel tip", children: <Icon name="chisel" /> },
  { value: "round", name: "Round tip", children: <Icon name="round" /> },
];

function Tip({ tool, settings: { tip, lines } }: Settings) {
  const keeps = lines !== false;

  return (
    <div className="line">
      <RadioGroup
        className="seg"
        label="Tip"
        style={{ width: 112 }}
        value={tip}
        options={TIPS}
        onPick={(next) => act().setInk(tool, "tip", next)}
      />
      <IconButton
        className="ib toggle"
        icon="lines"
        name="Keep to the lines of text"
        data-lines="1"
        aria-pressed={keeps}
        onClick={() => act().setInk(tool, "lines", !keeps)}
      />
    </div>
  );
}
