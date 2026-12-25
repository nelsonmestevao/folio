// The room: what light you read by, the wall, the board that the books stand on. What can be set about them is drawn from
// the state (components/room-panel.tsx).

import { engineState } from "./events.ts";
import type { LightView } from "./events.ts";
import type { UI } from "./interface.ts";
import { LIGHTS } from "./lighting.ts";
import type { LightId } from "./lights.ts";
import { WALLS } from "./palette.ts";
import { LIGHT_TILES } from "./pictures.ts";
import { themePalette } from "./textures.ts";

const CANDLE_KEY = "folio.candle.min";
/** How long a candle can burn */
export const MINUTES = [10, 15, 25, 45];
const NO_BOOK = "#3a4a3f"; // the wall in the colour of a book, before there is one

/** 9:05, of hours and minutes, or of minutes and seconds. */
const clock = (whole: number, sixtieth: number) =>
  `${Math.floor(whole)}:${String(Math.floor(sixtieth)).padStart(2, "0")}`;

export class Lamp {
  private ui: UI;

  constructor(ui: UI) {
    this.ui = ui;
  }

  private get lighting() {
    return this.ui.app.lighting;
  }

  toggle(force?: boolean, byShortcut = false) {
    if (!this.ui.pop("light-pop", force, byShortcut)) return;
    const L = this.lighting;
    if (!L.isOn(L.choice) && (L.room || L.candleLit)) L.setChoice(L.room || "candle");
    this.sync();
  }

  /** A tap lights it, one more puts it out. On one that burns while another's settings show, it brings up its own. */
  tap(id: LightId) {
    const L = this.lighting;
    const out = L.isOn(id) && L.choice === id;
    L.setChoice(id);
    if (LIGHTS[id].timer) {
      if (out) L.snuffCandle();
      else if (!L.candleLit) L.lightCandle(this.minutes);
    } else L.toggle(id, !out);
    this.syncLight();
  }

  /** A candle of so many minutes. */
  light(minutes: number) {
    try {
      localStorage.setItem(CANDLE_KEY, String(minutes));
    } catch {
      /* not remembered */
    }
    this.lighting.lightCandle(minutes);
    this.syncLight();
  }

  private get minutes() {
    let m = 25;
    try {
      m = parseInt(localStorage.getItem(CANDLE_KEY)!, 10);
    } catch {
      /* not remembered */
    }
    return MINUTES.includes(m) ? m : 25;
  }

  /** The bar's lamp, and what is open under it (twice a second while the candle burns). */
  syncLight() {
    const L = this.lighting;
    if (!L) return; // (at the start)
    const c = L.candleLit;
    const m = c ? Math.ceil(c.remaining / 60) : 0;
    const name = [
      "Light and room",
      L.room && LIGHTS[L.room].label,
      c && `candle, ${m} minutes left`,
    ];
    engineState.set({
      light: {
        on: !!(L.room || c),
        time: c ? `${m}′` : "",
        name: name.filter(Boolean).join(": "),
      },
    });
    this.sync();
  }

  /** What is open under the lamp. */
  sync() {
    const { ui, lighting: L } = this;
    const { app } = ui;
    if (ui.popped?.id !== "light-pop") return;
    const book = app.shelf && app.reader ? app.currentMeta() : null;
    engineState.set({
      room: {
        lights: LIGHT_TILES.map((id) => ({ id, on: L.isOn(id) })),
        light: L.isOn(L.choice) ? this.view(L.choice) : null,
        daylight: L.daylight,
        dark: L.dark,
        wall: app.theme,
        walls: WALLS.map(({ key, label, bg }) => ({
          key,
          label,
          bg: bg || (book ? themePalette(book.look).bg : NO_BOOK),
        })),
        board: app.plank,
      },
    });
  }

  /** The light that burns: what that real source can do, and no more. */
  private view(id: LightId): LightView {
    const L = this.lighting;
    const { brightness, warmth, time, liveliness, clock: follows } = L.settings(id);
    const left = L.candleLit?.remaining;
    const now = new Date();
    const hour = follows ? now.getHours() + now.getMinutes() / 60 : (time ?? 0);
    return {
      id,
      brightness,
      warmth,
      time,
      liveliness,
      clock: !!follows,
      hour: clock(hour, (hour % 1) * 60),
      side: L.sideOf(id) < 0 ? -1 : 1,
      minutes: this.minutes,
      left: left === undefined ? "" : clock(left / 60, left % 60),
    };
  }
}
