// What the parts of the reader share. Each part is a class in a module of its own, and `Reader` (reader.ts) gets the
// methods of them all; `ReaderPart` says which data and which methods a part finds on `this` besides its own.

import type { PDFDocumentProxy } from "pdfjs-dist";
import type * as THREE from "three";

import type { Sheet } from "./airleaf.ts";
import type { Bent } from "./bend.ts";
import type { Dims } from "./book3d.ts";
import type { BookLight } from "./booklight.ts";
import type { Gestures, PageHit, Touch } from "./gestures.ts";
import type { InkLayer, Tool } from "./ink.ts";
import type { Leaf } from "./leaf.ts";
import type { App } from "./main.ts";
import type { Flag } from "./markers.ts";
import type { OpenBook } from "./openbook.ts";
import type { Pages } from "./pages.ts";
import type { Paper } from "./paper.ts";
import type { ReaderFit } from "./reader-fit.ts";
import type { View } from "./reader-view.ts";
import type { Reader } from "./reader.ts";
import type { Entry } from "./shelf.ts";
import type { BookText, Hit, Numbers, PageWords, TextLine, WordBox } from "./text.ts";
import type { Fan, Flight, Turning } from "./turning.ts";
import type { Box, Line, TypedNote } from "./typed.ts";
import type { BookMeta, Outline, Rgb, Stroke } from "./types.ts";
import type { Typing } from "./typing.ts";
import type { Words } from "./words.ts";
import type { Past } from "./years.ts";

export type Timer = ReturnType<typeof setTimeout>;
export type Speed = { v: number };
export type Pose = { pos: THREE.Vector3; quat: THREE.Quaternion; scale: number };
/** Where the open book sits for reading. */
export type Fit = {
  pos: THREE.Vector3;
  scale: number;
  dist: number;
  openW: number;
  /** How far off it would have to be at its own size */
  need: number;
};

/** A spot of a page (u, v) of spread s, and how large it was seen (px for a centimetre). */
export type Spot = { s: number; side: number; u: number; v: number; cm: number };
/** Where you were reading, while you look elsewhere. */
export type Finger = { s: number; side: number; spot?: Spot | null };

/** A finger, the Pencil or the mouse, while it is down: where it came down, where it is, how fast it goes (px/s). */
export type Pointer = {
  id: number;
  x: number;
  y: number;
  x0: number;
  y0: number;
  t0: number;
  type: string;
  lx: number;
  ly: number;
  lt: number;
  vx: number;
  vy: number;
};

type Drawn = { leaf: Leaf; front: boolean; pen: boolean; id: number };
/** What a tool is doing: rubbing out, running along the lines of text, writing, or typing. */
export type Drawing =
  | (Drawn & { mode: "erase" })
  | (Drawn & { mode: "follow" | "ink"; page: number })
  /** It came down on a post-it or its line: a tap opens that, and a stroke begins once it moves */
  | (Drawn & { mode: "wait"; hit: PageHit; from: Touch })
  | (Drawn & {
      /** The typewriter. A tap opens the note under it, or begins one; a drag moves it. */
      mode: "type";
      page: number;
      note: TypedNote | null;
      /** Where it came down: on the page, on the screen, and how far from the note's corner */
      u: number;
      v: number;
      x0: number;
      y0: number;
      du: number;
      dv: number;
      moving: boolean;
    });

/** What a gesture does. It changes from one to another in place. */
export type Picking = {
  mode: "pick";
  /** The word it began with, or the one at the end that stays */
  word: [from: number, to: number];
  lift?: number;
  line?: TextLine;
  /** A finger held still on it */
  held?: boolean;
  /** The word under the finger now */
  now?: string;
};
export type Sliding = { mode: "slide"; from: number };
type Pinching = {
  mode: "pinch";
  d0: number;
  z0: number;
  mx: number;
  my: number;
  pan0: THREE.Vector2;
};
type Panning = { mode: "pan"; x: number; y: number; pan0: THREE.Vector2 };
/** A touch on a leaf in the air. */
export type Catching = {
  mode: "catch";
  fl: Flight;
  id: number;
  clock0: number;
  braked: boolean;
};
type Pending = {
  mode: "pending";
  hit?: PageHit | null;
  zoomed: boolean;
  /** Which page a drag toward the spine would take (+1, −1), or 0 */
  take?: number;
  /** It went down on a word, and picks words up once it moves */
  picks?: boolean;
  /** What was picked up before, while it waits for the last word */
  first?: Picked | null;
  /** px: moved no further, it's a tap */
  far: number;
};
export type Gesture = {
  /** A tap of it does nothing */
  quiet?: boolean;
  /** Most likely the hand that writes */
  hand?: boolean;
} & (
  | Picking
  | Sliding
  | Pinching
  | Panning
  | Catching
  | Pending
  | { mode: "turn" | "queued" | "none" }
  /** A dictionary lies beside the book: a word is looked up, a tap puts it away. far (px): the most it has moved */
  | { mode: "aside"; hit: PageHit | null; far: number }
);

/** The page's edge under the mouse. */
export type Hover = {
  side: number;
  amount: number;
  v: Speed;
  target: number;
  gu: number;
  gv: number;
  su: number;
  sv: number;
};
/** A leaf off its stack: which one, and the way it is going (1 to the left, −1 to the right). */
export type Raised = Bent & { k: number; dir: number };

/** A page's image: how high it is and how high the one on its way will be (px). */
export type PageImage = {
  tex: THREE.Texture | null;
  h: number;
  pending: number;
  /** How often it could not be drawn */
  tries?: number;
  /** The one kept from another time was asked for */
  fetched?: boolean;
  /** Is there type on it? */
  typed?: number | boolean;
  print?: Box[];
};

export type Search = { q: string; hits: Hit[]; at: number };
export type Picked = {
  page: number;
  t: PageWords;
  a: number;
  b: number;
  wash: WordBox[];
  fixed?: [number, number];
  /** Only the first word is picked up: the next tap says how far. hold: a finger held it, and may be done too */
  waits?: "tap" | "hold";
};
/** A highlighter running along the lines: the letter and the word it was set down on, and where. */
export type Follow = {
  page: number;
  t: PageWords;
  i: number;
  word: [from: number, to: number];
  line: TextLine;
  x: number;
  y: number;
  strokes: Stroke[];
};

export interface ReaderPart {
  app: App;

  // the book that is open: from `open` on
  entry: Entry | null;
  meta: BookMeta;
  d: Dims;
  /** This opening of the book, null once it is shut: what comes back from an earlier one is dropped */
  visit: object | null;
  doc: PDFDocumentProxy | null;
  /** One, or two for a heavy scan */
  docs: PDFDocumentProxy[];
  active: boolean;
  phase: "opening" | "reading" | "closing" | null;
  outline: Outline[] | null;

  // what it is made of
  root: THREE.Group;
  /** Made once for all books, when the first one opens */
  model: OpenBook;
  light: BookLight;
  /** The book lying still, as the lamps' light is worked out for it */
  lightFrame: THREE.Object3D;
  lightStale: boolean;
  openness: number;
  /** How far its boards stand out beyond the pages, at most */
  reach: number;
  paperRes: Paper;
  past: Past;

  // the leaves
  leafGroup: THREE.Group;
  /** Leaves to hand out, those handed out by their number, and the two endpapers */
  pool: Leaf[];
  leafOf: Map<number, Leaf>;
  ends: Leaf[];
  flights: Flight[];
  /** The one whose edge the mouse has raised */
  lifted: Raised | null;
  /** A jump: many leaves going over in one block */
  fan: Fan | null;
  /** Those in the air as the light and the shadow see them, from the right-hand side to the left */
  sheets: Sheet[];
  airSheets: Sheet[];

  // where you are: how many leaves lie on the left, and which of the two pages (0 the left, 1 the right)
  s: number;
  side: number;

  // how you see it
  /** Moved over for a dictionary (lexicon.ts): how far (px), and how much of that it has gone (0 … 1) */
  aside: { x: number; y: number; k: number } | null;
  zoom: number;
  zoomTarget: number;
  zoomV: Speed;
  pan: THREE.Vector2;
  panTarget: THREE.Vector2;
  panVX: Speed;
  panVY: Speed;
  panSoft: number;
  /** The zoom at which one page fills the screen (0: this one shows both) */
  alone: number;
  /** The one the view goes over with */
  riding: Flight | null;
  /** The flags' room over the page has to be made, or given back */
  refit: boolean;
  /** The book is fitted with room for them */
  flagsUp: boolean;
  flags: Flag[];

  // what is held
  tool: Tool | null;
  pointers: Map<number, Pointer>;
  gesture: Gesture | null;
  drawing: Drawing | null;
  hover: Hover;
  raycaster: THREE.Raycaster;
  penUpAt: number;
  lastTap: { t: number; x: number; y: number; turned?: Flight | null; bars?: boolean };
  holdT?: Timer;
  _saveT?: Timer | 0;
  _sayT?: Timer;

  // the pages' images and what is written on them
  pages: Map<number, PageImage>;
  placeholder: THREE.Texture;
  blankPaper: THREE.Texture;
  /** Which were kept from another time, and how high */
  kept: Map<number, number> | null;
  /** Its pages take long to unpack */
  heavy: boolean;
  press: Paper["press"];
  scanSamples: Rgb[];
  innerSamples: [page: number, margin: number | null][];
  ink: InkLayer;

  // its words
  text: BookText | null;
  nums: Numbers | null;
  search: Search | null;
  picked: Picked | null;
  /** The line whose bar is open, on the page that keeps it */
  lined: { page: number; line: Line } | null;

  // the reader's own (reader.ts)
  ageAhead: Reader["ageAhead"];
  ageLeaf: Reader["ageLeaf"];
  applyPaper: Reader["applyPaper"];
  goToPage: Reader["goToPage"];
  noteTurn: Reader["noteTurn"];
  onSpreadChanged: Reader["onSpreadChanged"];
  pickFlag: Reader["pickFlag"];
  placeLightFrame: Reader["placeLightFrame"];
  saveSpread: Reader["saveSpread"];
  sidesOf: Reader["sidesOf"];
  sideWith: Reader["sideWith"];
  leafWith: Reader["leafWith"];
  spreadPages: Reader["spreadPages"];
  syncFlags: Reader["syncFlags"];
  sayPages: Reader["sayPages"];
  undo: Reader["undo"];
  mayWrite: Reader["mayWrite"];
  updateBar: Reader["updateBar"];

  // the fit on the screen (reader-fit.ts)
  readonly halfWidth: number;
  readFit: ReaderFit["readFit"];
  readPose: ReaderFit["readPose"];

  // what you see (reader-view.ts)
  readonly solo: boolean;
  readonly zoomed: boolean;
  readonly nearing: boolean;
  across: View["across"];
  closest(): number;
  column: View["column"];
  endSlide: View["endSlide"];
  holdView: View["holdView"];
  lookAt: View["lookAt"];
  clampPan: View["clampPan"];
  pageAt: View["pageAt"];
  pageHere: View["pageHere"];
  returning: View["returning"];
  seen: View["seen"];
  settleView: View["settleView"];
  slide: View["slide"];
  startSlide: View["startSlide"];
  step: View["step"];
  takeAt: View["takeAt"];
  toggleZoomAt: View["toggleZoomAt"];
  turnAt: View["turnAt"];
  turning: View["turning"];
  zoomStep: View["zoomStep"];

  // the pages' images (pages.ts)
  assignLeafTextures: Pages["assignLeafTextures"];
  computeTexHeight: Pages["computeTexHeight"];
  prefetchSpread(...a: Parameters<Pages["prefetchSpread"]>): void;

  // small pictures of them (thumbs.ts)
  keepThumb(n: number, canvas: HTMLCanvasElement): Promise<void>;

  // turning (turning.ts)
  brakeAll: Turning["brakeAll"];
  canTurn: Turning["canTurn"];
  flightCompletes: Turning["flightCompletes"];
  grabCaught: Turning["grabCaught"];
  hitFlight: Turning["hitFlight"];
  layBack: Turning["layBack"];
  next: Turning["next"];
  prev: Turning["prev"];
  releaseDrag: Turning["releaseDrag"];
  startDrag: Turning["startDrag"];
  tapDrag: Turning["tapDrag"];
  turnOne: Turning["turnOne"];
  updateDrag: Turning["updateDrag"];

  // gestures (gestures.ts)
  bookPoint: Gestures["bookPoint"];
  hitPage: Gestures["hitPage"];
  ndc: Gestures["ndc"];
  worldPerPx: Gestures["worldPerPx"];
  openAt: Gestures["openAt"];
  linkUnder: Gestures["linkUnder"];
  startDrawing: Gestures["startDrawing"];
  zoomAround: Gestures["zoomAround"];

  // typed notes (typing.ts)
  dragNote: Typing["dragNote"];
  dropNote: Typing["dropNote"];
  editNote: Typing["editNote"];
  finishTyping: Typing["finishTyping"];
  goToNote: Typing["goToNote"];
  newNote: Typing["newNote"];
  noteUnder: Typing["noteUnder"];
  pointTypewriter: Typing["pointTypewriter"];
  takeNote: Typing["takeNote"];
  unfold: Typing["unfold"];

  // the words (words.ts)
  armHold: Words["armHold"];
  dragPicked: Words["dragPicked"];
  dropPicked: Words["dropPicked"];
  followEnd: Words["followEnd"];
  followFrom: Words["followFrom"];
  followTo: Words["followTo"];
  gripPicked: Words["gripPicked"];
  markFinds(): void;
  offerPicked(): void;
  pagePx: Words["pagePx"];
  readyWords: Words["readyWords"];
  spotOn: Words["spotOn"];
  startPicking: Words["startPicking"];
  tapWord: Words["tapWord"];
  showLine: Words["showLine"];
  dropLine: Words["dropLine"];
  linedBox: Words["linedBox"];
  boxRound: Words["boxRound"];
  followLine: Words["followLine"];
  underlinePicked: Words["underlinePicked"];
  newPost: Typing["newPost"];
  offerUndo: Typing["offerUndo"];
  wordUnder: Words["wordUnder"];
}
