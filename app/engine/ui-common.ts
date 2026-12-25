// Small things every part of the interface uses.
import { ICON } from "./icons.ts";

const NAMED: Record<string, string | undefined> = ICON;

/** An element of the page by its id. (All of them are in the page mount.ts makes, or in what was just put into a panel.) */
export const $ = <E extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as E;
const ESCAPED: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ESCAPED[c]);

/** A slider's track fills up to its value. */
export const fill = (r: HTMLInputElement) =>
  r.style.setProperty("--v", ((+r.value - +r.min) / (+r.max - +r.min || 1)).toFixed(4));

type Slider = {
  k: string;
  min: number;
  max: number;
  step: number;
  value: number;
  name: string;
  /** An icon's name, or HTML */
  from?: string;
  to?: string;
  cls?: string;
  style?: string;
};

/** A slider: the names of its ends (icons), its range, what it sets. */
export const slider = ({
  k,
  min,
  max,
  step,
  value,
  name,
  from = "",
  to = "",
  cls = "",
  style = "",
}: Slider) =>
  `<div class="sl">${NAMED[from] || from}<span class="tk ${cls}"><input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${esc(value)}" aria-label="${esc(name)}" title="${esc(name)}" style="--v:${((value - min) / (max - min || 1)).toFixed(4)};${style}"></span>${NAMED[to] || to}</div>`;

/** Tick one of a set. */
export const choose = (box: ParentNode, attr: string, key: unknown, state = "aria-checked") =>
  box
    .querySelectorAll<HTMLElement>(`[data-${attr}]`)
    .forEach((b) => b.setAttribute(state, String(b.dataset[attr] === String(key))));

/** Keys typed into a field are the field's; Enter leaves it (or does `enter`). */
export function typing(field: HTMLElement, enter: () => void = () => field.blur()) {
  field.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") enter();
    if (e.key === "Escape") field.blur();
  });
}

/** A field to search with, as it stands in a panel's head. */
export const field = (id: string, name: string, value = "") =>
  `<label class="find">${ICON.loupe}<input type="search" id="${id}" value="${esc(value)}" aria-label="${name}" placeholder="" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search"><span class="n" aria-live="polite"></span></label>`;
