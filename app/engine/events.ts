// Where the engine and the interface meet. The engine says how things are in one state (`EngineState`), and the interface
// asks for things through `EngineActions`. Neither knows more of the other: there is no React in here, and nothing out
// there touches the scene.

import type { GroupKey, OrderKey } from "./arrange.ts";
import type { TextAbout, TextChoice } from "./types.ts";

/** The popover that is open. The last three are still the engine's own (ui.ts). */
export type Menu = "add-menu" | "arrange-pop" | "account-menu" | "light-pop" | "goto" | "ink-pop";
/** The panel that is open. All but the index are still the engine's own (ui-panel.ts). */
export type PanelMode = "index" | "book" | "shelf" | "settings" | "details";

/** A book in the list of all books. */
export type BookRow = {
  id: string;
  title: string;
  author: string;
  /** Percent */
  read: number;
  canEdit: boolean;
  /** Its spine: how thick and how tall (px), its cloth's colour and what it is bound in */
  spine: { w: string; h: string; cloth: string; kind: string };
};

export type OwnShelf = { id: string; name: string; count: number };
export type Arrangement = {
  group: GroupKey;
  order: OrderKey;
  reverse: boolean;
  /** Both in words */
  label: string;
};

/** A few words at the foot of the screen, and what can be done about them. */
export type Toast = {
  on: boolean;
  text: string;
  /** 0 … 1: how far along something is */
  done: number | null;
  action: "sign-in" | "save" | "uploads" | null;
};

/**
 * chosen: nothing is sent yet; waiting: its turn comes; going: it is made and sent; known: the same file was on the shelf
 * already; failed: it can be tried again; unfit: it is no kind of file that Folio reads
 */
export type UploadStage = "chosen" | "waiting" | "going" | "added" | "known" | "failed" | "unfit";
export type UploadItem = {
  id: number;
  name: string;
  /** The folder it came in, which becomes a shelf, and the folders in there, which become a section */
  shelf: string | null;
  section: string | null;
  size: number;
  /** It is a text or an EPUB, which is set as a book first */
  text: boolean;
  stage: UploadStage;
  /** 0 … 1 */
  share: number;
  why: string | null;
};
export type UploadsState = {
  open: boolean;
  running: boolean;
  /** They stopped because the session has ended */
  signedOut: boolean;
  items: UploadItem[];
};

/** The first page of a text, set in one way. */
export type Sample = {
  canvas: HTMLCanvasElement;
  /** What it is printed on: the style of the element under it */
  under: Record<string, string>;
  /** Width over height */
  shape: string;
  /** What it was set in */
  style: string;
  about: TextAbout;
};

/** Notes that the server will not take. */
export type RefusedNote = {
  /** Tells it from the others */
  key: string;
  what: "marks" | "bookmark";
  bookId: string;
  page: number;
  title: string;
  why: string;
  /** Its book is no longer on the shelf */
  bookGone: boolean;
};
export type NotesState = {
  /** How many changes the server does not have yet, without the refused ones */
  waiting: number;
  /** The last try did not work: it is tried again */
  late: boolean;
  /** The session has ended: they wait for a new one */
  signedOut: boolean;
  refused: RefusedNote[];
};

export type EngineState = {
  /** It listens: before that, its buttons do nothing */
  ready: boolean;
  mode: "shelf" | "reading";
  /** How many books there are; null until they were counted */
  count: number | null;
  /** In the middle of the bar: the open book, or the shelf you are at in the bookcase */
  name: string;
  /** The open book */
  bookId: string | null;
  bookmarked: boolean;
  menu: Menu | null;
  panel: PanelMode | null;
  /** Goes up each time someone wants to search the books */
  searched: number;
  light: { on: boolean; time: string; name: string };
  arrangement: Arrangement;
  shelves: OwnShelf[];
  /** Every book in the shelf's order, while the list of them is open */
  books: BookRow[];
  /** The book you are at */
  here: string | null;
  toast: Toast;
  /** Files are held over the page */
  dropping: boolean;
  /** What was found in the open book stands where its name does */
  finding: boolean;
  uploads: UploadsState;
  notes: NotesState;
};

export type EngineActions = {
  // the bar
  closeBook(): void;
  toggleBookmark(): void;
  /** Open or close it; without a name, whatever is open closes */
  toggleMenu(menu: Menu | null): void;
  /** All books, or the open book's contents */
  toggleContents(): void;
  toggleDetails(): void;
  toggleSettings(): void;
  search(): void;
  openName(): void;
  closePanel(): void;
  /** The mouse is on the bar, or a finger: it does not fade meanwhile */
  holdBar(held: boolean): void;
  touchBar(): void;
  // the shelf
  setGroup(group: GroupKey): void;
  /** The one that is set already turns round */
  setOrder(order: OrderKey): void;
  createShelf(name: string): void;
  moveShelf(id: string, by: -1 | 1): void;
  openShelf(id: string): void;
  goToBook(id: string): void;
  removeBooks(ids: string[]): void;
  // adding books
  pickFiles(): void;
  pickFolder(): void;
  openUploads(): void;
  closeUploads(): void;
  dropUpload(id: number): void;
  startUploads(choice: TextChoice): void;
  retryUploads(): void;
  /** How texts were set the last time */
  lastChoice(): TextChoice;
  sample(id: number, choice: TextChoice): Promise<Sample>;
  // notes and messages
  sendNotes(): void;
  goToNote(note: RefusedNote): void;
  dropNote(note: RefusedNote): void;
  takeOffer(): void;
};

// ------------------------------------------------------------------ the state
const plain = (v: unknown): v is Record<string, unknown> =>
  !!v &&
  typeof v === "object" &&
  [Object.prototype, Array.prototype].includes(Object.getPrototypeOf(v));

/** Equal, or lists or plain objects with equal things in them */
export function same(a: unknown, b: unknown) {
  if (Object.is(a, b)) return true;
  if (!plain(a) || !plain(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length && keys.every((k) => k in b && Object.is(a[k], b[k]))
  );
}

export function createState<S extends object>(first: S) {
  let now = first;
  const listeners = new Set<() => void>();
  return {
    get: () => now,
    /** Only what is not `same` as before counts as a change. */
    set(patch: Partial<S>) {
      const news = (Object.keys(patch) as (keyof S)[]).filter((k) => !same(now[k], patch[k]));
      if (!news.length) return;
      now = { ...now, ...Object.fromEntries(news.map((k) => [k, patch[k]])) };
      for (const tell of listeners) tell();
    },
    subscribe(tell: () => void) {
      listeners.add(tell);
      return () => void listeners.delete(tell);
    },
  };
}

/** What `select` finds in a state. The last answer stays while a new one is the `same`. */
export function remember<S, T>(get: () => S, select: (state: S) => T) {
  let last: { value: T } | null = null;
  return () => {
    const value = select(get());
    if (!last || !same(last.value, value)) last = { value };
    return last.value;
  };
}

export const engineState = createState<EngineState>({
  ready: false,
  mode: "shelf",
  count: null,
  name: "",
  bookId: null,
  bookmarked: false,
  menu: null,
  panel: null,
  searched: 0,
  light: { on: false, time: "", name: "Light and room" },
  arrangement: { group: "none", order: "added", reverse: false, label: "" },
  shelves: [],
  books: [],
  here: null,
  toast: { on: false, text: "", done: null, action: null },
  dropping: false,
  finding: false,
  uploads: { open: false, running: false, signedOut: false, items: [] },
  notes: { waiting: 0, late: false, signedOut: false, refused: [] },
});

// ------------------------------------------------------------------ the actions
let actions: EngineActions | null = null;
/** main.ts gives them, once the engine listens. */
export const giveActions = (all: EngineActions) => void (actions = all);

/** Ask the engine for something. Controls are off until `ready`, so there is one by then. */
export function act(): EngineActions {
  if (!actions) throw new Error("The engine has not started.");
  return actions;
}
