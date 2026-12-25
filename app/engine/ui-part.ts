// What the parts of the interface share. Each part is a class in a module of its own, and `UI` (ui.ts) gets the methods
// of them all; `UIPart` says which data and which methods a part finds on `this` besides its own.
//
// Two kinds of cast come back in all parts. What a `data-…` attribute holds (`b.dataset.tool as Tool`) was written there by the
// same part, from the list the type names. And what an event comes from (`e.target as HTMLElement`) is an element of the
// part's own markup.

import type { Tool } from "./ink.ts";
import type { LightId } from "./lights.ts";
import type { App } from "./main.ts";
import type { BookUI } from "./ui-book.ts";
import type { InkUI } from "./ui-ink.ts";
import type { PanelUI } from "./ui-panel.ts";
import type { RoomUI } from "./ui-room.ts";
import type { ShelfUI } from "./ui-shelf.ts";
import type { Setting, TypeUI } from "./ui-type.ts";
import type { UI } from "./ui.ts";

export type Timer = ReturnType<typeof setTimeout>;
export type PanelMode = "index" | "book" | "shelf" | "settings" | "details" | "type";

/** What the bars say about the open book (Reader.updateBar). */
export type BarState = {
  left: number | null;
  right: number | null;
  first: number;
  pages: number;
  tool: Tool | null;
  bookmarked: boolean;
  canPrev: boolean;
  canNext: boolean;
  undo: boolean;
  redo: boolean;
};

export interface UIPart {
  app: App;
  body: HTMLElement;
  panel: HTMLElement;
  panelBody: HTMLElement;
  panelMode: PanelMode | null;
  /** The popover that is open, and the button it belongs to */
  popped: { id: string; by: string | null } | null;

  // the book's panel (ui-book.ts)
  bookTab?: string;
  findsFrom?: number;
  findsMore?: IntersectionObserver;
  /** Listeners that are set on the panel's body once */
  goInBook?: (e: Event) => void;
  goPage?: (e: Event) => void;
  pickType?: (e: Event) => void;
  // one book's details (ui-panel.ts)
  detailsTab?: string;
  detailsOf?: string;
  // the tools (ui-ink.ts)
  tools: HTMLElement[];
  inkTool?: Tool;
  // which light's settings are shown (ui-room.ts)
  rowsFor?: LightId | null;
  // how a text is set (ui-type.ts)
  type?: Setting;

  // the interface's own (ui.ts)
  readonly reading: boolean;
  closePopovers: UI["closePopovers"];
  placePop: UI["placePop"];
  pokeChrome: UI["pokeChrome"];
  pop: UI["pop"];
  syncName: UI["syncName"];
  toast: UI["toast"];
  // its parts'
  openBook: BookUI["openBook"];
  syncFinder: BookUI["syncFinder"];
  syncTools: InkUI["syncTools"];
  closePanel: PanelUI["closePanel"];
  openIndex: PanelUI["openIndex"];
  openPanel: PanelUI["openPanel"];
  openShelfPanel: PanelUI["openShelfPanel"];
  tabs: PanelUI["tabs"];
  syncRoom: RoomUI["syncRoom"];
  toggleArrangePop: ShelfUI["toggleArrangePop"];
  openType: TypeUI["openType"];
}
