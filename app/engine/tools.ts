// The tools in the tray: which one is in hand, in which ink, and whose settings are open. The tray and the settings
// themselves are drawn from the state (components/tray.tsx, components/ink-tools.tsx).

import { engineState } from "./events.ts";
import type { ToolsView } from "./events.ts";
import { inkSettings, TOOL_KIND } from "./ink.ts";
import type { Tool } from "./ink.ts";
import type { UI } from "./interface.ts";
import type { Rgb } from "./types.ts";

const NAMES = {
  pen: "Pen",
  pencil: "Pencil",
  marker: "Highlighter",
  under: "Underliner",
  type: "Typewriter",
  eraser: "Eraser",
  select: "Select words",
};
const TOOLS: Tool[] = ["select", "pen", "pencil", "yellow", "pink", "under", "type", "eraser"];
/** These always have a place in the tray. A narrow one has room for one more, and the others are in More tools. */
export const PLACED: Tool[] = ["select", "yellow", "under"];
const BOBS = 2300; // ms: how long a tool says that there is more to it
const hexRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;

/** The colour that a tool writes in. */
export function inkOf(tool: Tool): Rgb {
  if (tool === "eraser" || tool === "select") return [0, 0, 0];
  if (tool === "pen") return inkSettings.penColor().rgb;
  if (tool === "type") return inkSettings.typeColor().rgb;
  if (tool === "under") return hexRgb(inkSettings.underColor().ui);
  if (tool === "pencil") return inkSettings.pencilColor().rgb || inkSettings.pencilGrade().rgb;
  return hexRgb(inkSettings.markerColor(tool).ui);
}

function colourName(tool: Tool) {
  if (tool === "eraser" || tool === "select") return "";
  if (tool === "pen") return inkSettings.penColor().name;
  if (tool === "type") return inkSettings.typeColor().name;
  if (tool === "pencil") return inkSettings.pencilColor().name;
  return inkSettings.markerColor(tool).name;
}

export class Tools {
  private ui: UI;

  constructor(ui: UI) {
    this.ui = ui;
    inkSettings.onChange(() => this.sync());
    this.sync();
  }

  private get reader() {
    return this.ui.app.reader;
  }

  /** Each tool in its ink, and the settings of the one that they are open for. */
  sync(change: Partial<Pick<ToolsView, "open" | "bobs" | "spare">> = {}) {
    const { open, bobs, spare } = { ...engineState.get().tools, ...change };
    engineState.set({
      tools: {
        open,
        bobs,
        spare,
        all: TOOLS.map((tool) => {
          const kind = TOOL_KIND[tool] || (tool === "select" ? tool : "eraser");
          const colour = colourName(tool);
          const name = NAMES[kind] + (colour ? `, ${colour.toLowerCase()}` : "");
          return { tool, kind, name, rgb: inkOf(tool) };
        }),
        settings: open && { ...inkSettings.get(open) },
      },
    });
  }

  /** This one is in hand now (null: none). */
  took(tool: Tool | null) {
    if (tool && !PLACED.includes(tool) && engineState.get().tools.spare !== tool)
      this.sync({ spare: tool });
  }

  /**
   * Tap: take a tool up. A second tap shows its settings, and the next one closes them. With settings open, a tap on
   * another tool shows that one's. Read puts it back.
   */
  tap(tool: Tool) {
    const { reader, ui } = this;
    if (ui.popped?.id === "ink-pop") {
      if (engineState.get().tools.open === tool) this.toggleSettings(false);
      else this.hold(tool);
      return;
    }
    ui.closePopovers();
    if (reader.tool === tool && tool !== "select") return this.toggleSettings(true, tool);
    reader.setTool(tool);
    ui.pokeChrome();
    if (reader.tool === tool) this.hint();
  }

  /** Hold: take it up (if it isn't in hand) and open its settings, if it has any. */
  hold(tool: Tool) {
    const { reader, ui } = this;
    if (reader.tool !== tool) reader.setTool(tool);
    if (tool === "select") ui.closePopovers();
    else if (reader.tool === tool) this.toggleSettings(true, tool);
  }

  /** No tool in hand: a tap and a swipe turn the page. */
  putBack() {
    const { reader, ui } = this;
    ui.closePopovers();
    if (reader.tool) reader.setTool(reader.tool);
    ui.pokeChrome();
  }

  toggleSettings(force?: boolean, tool = engineState.get().tools.open) {
    if (force !== false && !tool) return;
    this.sync({ open: tool });
    this.ui.pop("ink-pop", force);
  }

  /** Once: the tool bobs, to say there is more to it. */
  private hint() {
    if (this.reader.tool === "select") return this.sayHow();
    try {
      if (localStorage.getItem("folio.hint.ink")) return;
      localStorage.setItem("folio.hint.ink", "1");
    } catch {
      return;
    }
    this.sync({ bobs: this.reader.tool });
    setTimeout(() => this.sync({ bobs: null }), BOBS);
  }

  /** Once: how words are selected. */
  private sayHow() {
    try {
      if (localStorage.getItem("folio.hint.select")) return;
      localStorage.setItem("folio.hint.select", "1");
    } catch {
      return;
    }
    this.ui.toast("Drag over words, or tap the first and the last one.", 5000);
  }
}
