// Which keys belong to the control that has the focus, and not to the shelf or the book. The engine listens on the whole
// window: without this, Enter on a button would open a book.

const FIELDS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const PRESSED = new Set(["BUTTON", "A", "SUMMARY"]);

/** What someone types in, or picks from by letters. (A slider and a tick are fields too, but have no use for them.) */
export const TYPED = "input:not([type=checkbox], [type=range]), select, textarea";

/** What opens from a button and is a list of things to do: it keeps the keys for itself. */
export const MENUS = new Set([
  "more-menu",
  "shelves-menu",
  "add-menu",
  "arrange-pop",
  "account-menu",
]);

/**
 * byKeys: someone went there with the keyboard: not with a click, and it didn't only get the focus back. inDialog: a dialog
 * lies over everything. inPopover: it is on something in a popover, and not on the popover itself. inMenu: it is on or in
 * one of `MENUS`. typing: it is in one of `TYPED`.
 */
type Focus = {
  tag: string;
  byKeys: boolean;
  inDialog: boolean;
  inPopover: boolean;
  inMenu: boolean;
  typing: boolean;
};

/** A key that no button and no slider does anything with: a letter, a digit or a sign, also with Ctrl (⌘). */
export const isShortcut = (key: string) => key === "F3" || (key.length === 1 && key !== " ");

/** The key would press what has the focus. */
export const isPressed = (tag: string, key: string) =>
  PRESSED.has(tag) && (key === "Enter" || key === " ");

export const isField = (tag: string) => FIELDS.has(tag);

/**
 * A dialog keeps all of them. A field and a menu keep all but Escape, which leads out of them. From anywhere else the
 * shortcuts work: L closes the light that it has opened. What is in a popover, and a slider, keep the rest, like the
 * arrows. A button keeps the two that press it, but only for someone who got there with the keyboard: after a click on the
 * bookmark, the space bar still turns the page.
 */
export function isForControl(focus: Focus, key: string) {
  const { tag, byKeys, inDialog, inPopover, inMenu, typing } = focus;
  if (inDialog) return true;
  if (key === "Escape") return false;
  if (typing || inMenu) return true;
  if (isShortcut(key)) return false;
  if (inPopover || isField(tag)) return true;
  return byKeys && isPressed(tag, key);
}

/** Someone is typing in a panel that is about to close: the panel takes the focus, so that the field saves first. */
export function leaveField() {
  const at = document.activeElement;
  if (at && isField(at.tagName)) at.closest<HTMLElement>(".panel")?.focus({ preventScroll: true });
}
