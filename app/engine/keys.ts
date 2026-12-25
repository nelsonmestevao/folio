// Which keys belong to the control that has the focus, and not to the shelf or the book. The engine listens on the whole
// window: without this, Enter on a button would open a book.

const FIELDS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const PRESSED = new Set(["BUTTON", "A", "SUMMARY"]);

/**
 * byKeys: the focus came there with the keyboard, not with a click. inDialog: a dialog lies over everything. inPopover: it
 * is in what a button has opened.
 */
type Focus = { tag: string; byKeys: boolean; inDialog: boolean; inPopover: boolean };

export const isField = (tag: string) => FIELDS.has(tag);

/**
 * A dialog keeps all of them. A field and an open popover keep all but Escape, which leads out of them. A button keeps
 * the two that press it, but only for someone who got there with the keyboard: after a click on the bookmark, the space
 * bar still turns the page.
 */
export function isForControl({ tag, byKeys, inDialog, inPopover }: Focus, key: string) {
  if (inDialog) return true;
  if (key === "Escape") return false;
  if (inPopover || isField(tag)) return true;
  return byKeys && PRESSED.has(tag) && (key === "Enter" || key === " ");
}
