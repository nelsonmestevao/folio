// Where the engine and the interface meet. The engine says how things are in one state (`EngineState`), and the interface
// asks for things through `EngineActions`. Neither knows more of the other: there is no React in here, and nothing out
// there touches the scene.

import type { GroupKey, OrderKey } from "./arrange.ts";
import type { BindingKind } from "./binding.ts";
import type { ChoiceView, DictionariesView, LexiconView } from "./dictionaries.ts";
import type { Tool, ToolKind, ToolSettings } from "./ink.ts";
import type { LightId } from "./lights.ts";
import type { Emphasis, NoteStyle } from "./note-text.ts";
import type { Theme } from "./palette.ts";
import type { ScreenBox } from "./place.ts";
import type { Look, PaperChoice, Rgb, TextAbout, TextChoice } from "./types.ts";
import type {
  BookPart,
  BookView,
  ContentsView,
  FindsView,
  NoteRow,
  SettingsPart,
  SettingsView,
  ShelfView,
} from "./views.ts";

/** The popover that is open */
export type Menu =
  | "more-menu"
  | "shelves-menu"
  | "add-menu"
  | "arrange-pop"
  | "account-menu"
  | "light-pop"
  | "goto"
  | "tools-menu"
  | "ink-pop";
/** The panel that is open */
export type PanelMode = "index" | "book" | "shelf" | "settings" | "details" | "dictionaries";

/** A book in the list of all books. */
export type BookRow = {
  id: string;
  title: string;
  author: string;
  shelf: string | null;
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
  action: "sign-in" | "save" | "uploads" | "undo-note" | null;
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
  /** It came in no folder: it goes to the shelf that is picked for all of these */
  loose: boolean;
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
  /** Which of your shelves the loose files go to; null: none */
  place: string | null;
  items: UploadItem[];
};

/** A backup is to be brought back, and would add books for everyone: is that all right? */
export type RestoreAsk = {
  adds: number;
  /** … of these, how many someone else had added */
  others: number;
  /** Books in it that are on the shelf already */
  here: number;
  /** The settings and the shelves come along */
  fresh: boolean;
};
/** null: nothing comes back */
export type RestoreAnswer = "all" | "mine" | null;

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

/** A light that burns: what that real source can do. */
export type LightView = {
  id: LightId;
  brightness: number;
  warmth?: number;
  time?: number;
  liveliness?: number;
  /** It follows the clock; `hour`: the time of day that it shows */
  clock: boolean;
  hour: string;
  side: -1 | 1;
  /** Of a candle: how long it burns, and what is left of that */
  minutes: number;
  left: string;
};

/** What is open under the lamp in the bar. */
export type RoomView = {
  lights: { id: LightId; on: boolean }[];
  /** The one whose settings show; null: none is on */
  light: LightView | null;
  daylight: number;
  dark: boolean;
  wall: Theme;
  walls: { key: Theme; label: string; bg: string }[];
  board: string;
};

/** What the tray says about the open book. */
export type TrayView = {
  /** What the open pages are called; `right`: null when there is one */
  left: string;
  right: string | null;
  canPrev: boolean;
  canNext: boolean;
  undo: boolean;
  redo: boolean;
  /** In hand */
  tool: Tool | null;
  /** After a jump: the page where you were reading, to go back to */
  back: string | null;
  magnifier: boolean;
};

/** The tools, each in its ink. */
export type ToolsView = {
  all: { tool: Tool; kind: ToolKind | "eraser" | "select"; name: string; rgb: Rgb }[];
  /** The one whose settings are open (or were last) */
  open: Tool | null;
  settings: ToolSettings | null;
  /** It says that there is more to it */
  bobs: Tool | null;
  /** Used last of those that have no place of their own in a narrow tray: this one stands there */
  spare: Tool;
};

/** To go to a page. */
export type GotoView = {
  /** Where you are */
  at: number;
  first: number;
  pages: number;
  /** The book uses ordinary PDF page numbers */
  plain: boolean;
  /** What the last page is called */
  last: string;
  loaded: boolean;
  shape: number;
  /** Pages with bookmarks */
  flags: number[];
  /** Another when the pages are called something else */
  named: number;
};

/** The typed note that is open. */
export type TypingView = Emphasis & {
  /** Another for each note */
  note: number;
  text: string;
  field: { width: number; pad: number; lead: number };
  /** Its ink and its post-it's colour (TYPE_COLORS and MARKER_COLORS in ink.ts) */
  ink: string | null;
  paper: string | null;
  onPaper: boolean;
  /** Words in the book are underlined for it */
  lined: boolean;
  hand: boolean;
  points: number;
  /** There was more than it has room for */
  full: boolean;
};

/** The label of a raised flag. `name`: of its bookmark, if it has one */
export type FlagTipView = { key: string; name: string; label: string };

export type EngineState = {
  /** It listens: before that, its buttons do nothing */
  ready: boolean;
  mode: "shelf" | "reading";
  /** What is open is a dictionary, and no book of yours */
  consulting: boolean;
  /** How many books there are; null until they were counted */
  count: number | null;
  /** A shelf can have no book to show details for, even when others have books. */
  shelfBook: { id: string; at: string | null } | null;
  /** In the middle of the bar: the open book, or the shelf you are at in the bookcase */
  name: string;
  /** The open book */
  bookId: string | null;
  bookmarked: boolean;
  /** The pages you can see, for screen readers. `words`: their paragraphs; null while they are being read */
  pages: { page: number; name: string; words: string[] | null }[];
  menu: Menu | null;
  /** A shortcut opened it, and not its button: the keys are still for the shelf or the book */
  byShortcut: boolean;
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
  room: RoomView | null;
  tray: TrayView;
  tools: ToolsView;
  goto: GotoView | null;
  /** Words are selected: what they can be marked with. `first`: only the first is, and the next tap says how far. */
  picked: {
    first: boolean;
    paper: Rgb;
    marker: { name: string; colour: string };
    line: { name: string; colour: string };
    /** It can be looked up */
    word: boolean;
    /** They stand in a dictionary, which doesn't have this word */
    lacks: boolean;
    /** … which lies there alone, so that it can be searched */
    alone: boolean;
  } | null;
  /** Which dictionary a word is looked up in */
  choice: ChoiceView | null;
  /** The dictionary that is open */
  lexicon: LexiconView | null;
  dictionaries: DictionariesView | null;
  /** A line under words has its bar open. `colour`: which of the six it is */
  line: { colour: string | null; rgb: Rgb } | null;
  /** The word that a finger covers while it selects */
  covered: string | null;
  flag: FlagTipView | null;
  typing: TypingView | null;
  /** The book and the shelf whose panel is open */
  details: BookView | null;
  shelf: ShelfView | null;
  settings: SettingsView | null;
  /** The open book's own panel: its contents and pages, what was found, what you marked and wrote */
  contents: ContentsView | null;
  finds: FindsView | null;
  written: NoteRow[] | null;
  toast: Toast;
  /** Files are held over the page */
  dropping: boolean;
  /** What was looked for in the open book, to step through while its panel is shut (`at`: -1 before the first step) */
  finder: { q: string; at: number; count: number } | null;
  uploads: UploadsState;
  restore: RestoreAsk | null;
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
  removeBook(id: string): void;
  // the settings
  showSettings(part: SettingsPart): void;
  /** Not `final`: a slider still moves */
  setLibraryPaper(paper: PaperChoice, final: boolean): void;
  setSounds(on: boolean): void;
  /** Books wear as they are read */
  setWears(on: boolean): void;
  /** The other side's print shows more */
  setStrongThrough(on: boolean): void;
  setNewBinding(kind: BindingKind): void;
  saveBackup(): void;
  pickBackup(): void;
  // the room
  /** Light it, or put it out */
  tapLight(id: LightId): void;
  setLight(
    id: LightId,
    key: "brightness" | "warmth" | "time" | "liveliness" | "side",
    value: number,
  ): void;
  followClock(id: LightId, on: boolean): void;
  lightCandle(minutes: number): void;
  addCandleTime(minutes: number): void;
  setDaylight(value: number): void;
  setDark(on: boolean): void;
  setWall(wall: Theme): void;
  setBoard(board: string): void;
  // the tray
  turnPage(by: -1 | 1): void;
  /** To where you were reading, after a jump */
  goBack(): void;
  undo(): void;
  redo(): void;
  toggleMagnifier(): void;
  /** Take a tool up, or show its settings */
  tapTool(tool: Tool): void;
  /** … and open its settings */
  holdTool(tool: Tool): void;
  /** Put back what is in hand */
  putToolBack(): void;
  /** The tool in hand was tapped while the tray was away */
  showTray(): void;
  setInk<K extends keyof ToolSettings>(tool: Tool, key: K, value: ToolSettings[K]): void;
  resetInk(tool: Tool): void;
  /** What a page is called, and which page is called that (null: none) */
  pageName(page: number): string;
  chapterAt(page: number): string | undefined;
  pageCalled(name: string, near: number, first: number): number | null;
  /** Close the slider and go there */
  jumpTo(page: number): void;
  /** This number is printed on a page; null: forget what was said about it */
  numberPage(page: number, printed: number | null): void;
  // words picked up, and a raised flag
  copyPicked(): void;
  postPicked(): void;
  markPicked(): void;
  underlinePicked(): void;
  // a line under words
  postLine(): void;
  dyeLine(id: string): void;
  removeLine(): void;
  closeLine(): void;
  /** No more than the first word */
  keepWord(): void;
  /** Look the word up in a dictionary */
  lookUpPicked(): void;
  // dictionaries
  openDictionaries(): void;
  /** Look for a word in them, or for one of them by name */
  lookInDictionaries(query: string): void;
  moreDictionaries(): void;
  /** Open one, or have the server fetch it */
  takeDictionary(id: string): void;
  openEntry(dict: string, k: number): void;
  preferDictionary(id: string): void;
  /** … of the few beside a word */
  chooseDictionary(id: string): void;
  otherDictionaries(): void;
  closeChoice(): void;
  /** The word before; another word of the same form */
  wordBefore(): void;
  otherWord(at: number): void;
  putDictionaryAway(): void;
  /** Look for them in the book */
  findPicked(): void;
  goToFlag(): void;
  // the typed note that is open
  typeWords(text: string): void;
  selectNote(start: number, end: number): void;
  styleNote(hand: boolean, points: number): void;
  formatNote(style: NoteStyle, start: number, end: number): void;
  /** Its ink, or its post-it's colour */
  dyeNote(key: "color" | "paper", id: string): void;
  /** Move it by so many steps to the right and down */
  nudgeNote(dx: number, dy: number, resize: boolean): void;
  /** Take hold of it at a place on the screen, carry it along, and lay it down */
  grabNote(x: number, y: number, resize: boolean): void;
  carryNote(x: number, y: number): void;
  layNote(cancel?: boolean): void;
  foldNote(): void;
  deleteNote(): void;
  /** Bring back the note that was just deleted */
  restoreNote(): void;
  closeNote(): void;
  // the open book's own panel
  showPart(part: BookPart): void;
  openIndex(): void;
  goToPage(page: number): void;
  /** Look for words; for none: stop looking */
  lookFor(words: string): void;
  /** … and go to the next one */
  goOn(words: string): void;
  goToFind(at: number): void;
  moreFinds(where: "before" | "after"): void;
  stepFinds(by: -1 | 1): void;
  endSearch(): void;
  /** The address of a page's small picture; null: it isn't wanted any more */
  thumb(page: number): Promise<string | null>;
  /** Only these are in view: the others needn't be drawn */
  keepThumbs(pages: Set<number>): void;
  nameBookmark(spread: number, name: string): void;
  copyNotes(): void;
  /** Go to a typed note in the list, and open it */
  openTyped(key: string): void;
  // your shelves
  renameShelf(id: string, name: string): void;
  renameSection(shelf: string, from: string, to: string): void;
  removeShelf(id: string): void;
  /** Make one, and go on with its panel */
  startShelf(name: string): void;
  // one book
  /** Open it: at a page, or where you were */
  openAt(id: string, page?: number): void;
  renameBook(id: string, names: { title?: string; author?: string }): void;
  /** Put it on one of your shelves; null: on none */
  putOnShelf(id: string, shelf: string | null): void;
  putOnNewShelf(id: string, name: string): void;
  setSection(id: string, name: string): void;
  setLook(id: string, patch: Partial<Look>): void;
  /** Every book, and the new ones too */
  bindAll(kind: BindingKind): void;
  /** Its own paper; null: the library's. Not `final`: a slider still moves. */
  setPaper(id: string, paper: PaperChoice | null, final: boolean): void;
  exportBook(id: string): void;
  /** Its cover or spine as `look` would have it, `height` px high; null: the book is gone */
  picture(
    id: string,
    what: "cover" | "spine",
    look: Look,
    height: number,
  ): Promise<HTMLCanvasElement | null>;
  // adding books
  pickFiles(): void;
  pickFolder(): void;
  openUploads(): void;
  closeUploads(): void;
  dropUpload(id: number): void;
  /** Put the chosen loose files on one of your shelves; null: on none */
  placeUploads(shelf: string | null): void;
  startUploads(choice: TextChoice): void;
  retryUploads(): void;
  answerRestore(answer: RestoreAnswer): void;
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
  consulting: false,
  count: null,
  shelfBook: null,
  name: "",
  bookId: null,
  bookmarked: false,
  pages: [],
  menu: null,
  byShortcut: false,
  panel: null,
  searched: 0,
  light: { on: false, time: "", name: "Light and room" },
  arrangement: { group: "none", order: "added", reverse: false, label: "" },
  shelves: [],
  books: [],
  here: null,
  room: null,
  tray: {
    left: "",
    right: null,
    canPrev: false,
    canNext: false,
    undo: false,
    redo: false,
    tool: null,
    back: null,
    magnifier: false,
  },
  tools: { all: [], open: null, settings: null, bobs: null, spare: "pen" },
  goto: null,
  picked: null,
  choice: null,
  lexicon: null,
  dictionaries: null,
  line: null,
  covered: null,
  flag: null,
  typing: null,
  details: null,
  shelf: null,
  settings: null,
  contents: null,
  finds: null,
  written: null,
  toast: { on: false, text: "", done: null, action: null },
  dropping: false,
  finder: null,
  uploads: { open: false, running: false, signedOut: false, place: null, items: [] },
  restore: null,
  notes: { waiting: 0, late: false, signedOut: false, refused: [] },
});

/** Where on the screen the picked words, the raised flag and the open note are. */
export type Spots = {
  picked: ScreenBox | null;
  line: ScreenBox | null;
  covered: ScreenBox | null;
  flag: ScreenBox | null;
  typing: ScreenBox | null;
  /** The part of the screen that a dictionary has */
  lexicon: ScreenBox | null;
};
/**
 * Apart from the rest: it changes with each frame while something moves, and only what stands beside them listens
 * (hooks/use-spot.ts).
 */
export const spots = createState<Spots>({
  picked: null,
  line: null,
  covered: null,
  flag: null,
  typing: null,
  lexicon: null,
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
