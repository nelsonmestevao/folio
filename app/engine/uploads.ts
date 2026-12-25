// The files that someone wants to add: chosen first, sent when they say so, one at a time (that keeps memory low on an
// iPad). Each says how it went, and a failed one can be tried again.

import { signedOut } from "../lib/queries.ts";
import { UploadError } from "../lib/upload.ts";
import type { Shelf } from "./arrange.ts";
import type { UploadItem, UploadStage } from "./events.ts";
import { isPdf, isText } from "./filekind.ts";
import type { TextChoice } from "./types.ts";

/** A file, and the shelf and the section that it goes to by the folders it lay in. */
type InFolder = { file: File; shelf?: string | null; section?: string | null };
/** A file that lay in no folder. place: the shelf it goes to, unless another was picked for such files. */
type Loose = { file: File; place: Shelf | null };
export type Lot = InFolder | Loose;
/** shelfId: the very shelf that was picked, as two can have the same name; null: `shelf` is a folder's name */
export type Wanted = {
  file: File;
  shelf: string | null;
  shelfId: string | null;
  section: string | null;
};

type Deps = {
  /** Make a book of it and send it. known: the same file was there already. Throws when it can't. */
  send(
    wanted: Wanted,
    choice: TextChoice,
    step: (share: number) => void,
  ): Promise<{ known: boolean }>;
  /** Do it once nothing else is brought in. */
  turn(work: () => Promise<void>): Promise<void>;
  /** `items` or `running` is another now. */
  tell(): void;
};

const UNREADABLE = "Folio can’t read this file.";
const UNFIT = "Folio reads PDF, EPUB and text files.";
const NOT_SENT = "Not sent: the server could not be reached.";
const SIGN_IN = "Not sent: you are signed out.";

export class Uploads {
  items: UploadItem[] = [];
  running: Promise<void> | null = null;
  /** The last ones stopped because nobody is signed in any more. */
  signedOut = false;
  /** Those that were asked for last */
  lot: number[] = [];
  /** The shelf for loose files; null: none; undefined: the next of them bring theirs along */
  place: Shelf | null | undefined;
  private files = new Map<number, Wanted>();
  private choices = new Map<number, TextChoice>();
  private count = 0;

  constructor(private deps: Deps) {}

  add(lots: Lot[]) {
    const news = lots.map((lot): UploadItem => {
      const { file } = lot;
      const loose = "place" in lot;
      if (loose && this.place === undefined) this.place = lot.place;
      const at = loose ? this.place : null;
      const { shelf = null, section = null } = loose ? { shelf: at?.name } : lot;
      const id = ++this.count;
      const fit = isText(file) || isPdf(file);
      if (fit) this.files.set(id, { file, shelf, shelfId: at?.id ?? null, section });
      const { name, size } = file;
      return {
        id,
        name,
        shelf,
        section,
        loose,
        size,
        text: isText(file),
        stage: fit ? "chosen" : "unfit",
        share: 0,
        why: fit ? null : UNFIT,
      };
    });
    this.items = [...this.items, ...news];
    this.deps.tell();
  }

  fileOf = (id: number) => this.files.get(id)?.file;

  /** Pick the shelf for the loose files: those that are chosen, and those still to come. */
  putAt(place: Shelf | null) {
    this.place = place;
    const shelf = place?.name ?? null;
    this.items = this.items.map((item) => {
      if (!item.loose || item.stage !== "chosen") return item;
      const wanted = this.files.get(item.id)!;
      this.files.set(item.id, { ...wanted, shelf, shelfId: place?.id ?? null });
      return { ...item, shelf };
    });
    this.deps.tell();
  }

  /** Leave out a file that was not sent yet. */
  drop(id: number) {
    const item = this.items.find((x) => x.id === id);
    if (item?.stage !== "chosen" && item?.stage !== "unfit") return;
    this.files.delete(id);
    this.items = this.items.filter((x) => x !== item);
    this.deps.tell();
  }

  /** Take those off the list that are at one of these stages. */
  sweep(...stages: Exclude<UploadStage, "waiting" | "going">[]) {
    const gone = this.items.filter((x) => (stages as UploadStage[]).includes(x.stage));
    if (!gone.length) return;
    for (const { id } of gone) {
      this.files.delete(id);
      this.choices.delete(id);
    }
    this.items = this.items.filter((x) => !gone.includes(x));
    this.deps.tell();
  }

  /** Send what was chosen. choice: how the texts among them are set, for good. */
  run(choice: TextChoice) {
    return this.go("chosen", (id) => this.choices.set(id, choice));
  }

  /** Send what failed again, set as it was asked for then. */
  retry() {
    return this.go("failed");
  }

  private go(stage: "chosen" | "failed", first: (id: number) => void = () => {}) {
    if (!this.running) this.lot = [];
    this.signedOut = false;
    for (const item of this.items)
      if (item.stage === stage) {
        first(item.id);
        this.lot.push(item.id);
        this.change(item.id, { stage: "waiting", share: 0, why: null });
      }
    this.running ??= this.deps.turn(() => this.work());
    this.deps.tell();
    return this.running;
  }

  /** (At once, so that what is asked for next begins anew.) */
  private end(out: boolean) {
    this.running = null;
    this.signedOut = out;
    this.deps.tell();
  }

  private change(id: number, patch: Partial<UploadItem>) {
    this.items = this.items.map((x) => (x.id === id ? { ...x, ...patch } : x));
  }

  private async work() {
    for (;;) {
      const item = this.items.find((x) => x.stage === "waiting");
      if (!item) return this.end(false);
      const { id, name } = item;
      const say = (patch: Partial<UploadItem>) => {
        this.change(id, patch);
        this.deps.tell();
      };
      say({ stage: "going" });
      try {
        const choice = this.choices.get(id) ?? {};
        const { known } = await this.deps.send(this.files.get(id)!, choice, (share) =>
          say({ share }),
        );
        this.files.delete(id); // (a large one takes room)
        say({ stage: known ? "known" : "added", share: 1 });
      } catch (err) {
        console.error("import failed", name, err);
        say({ stage: "failed", why: err instanceof UploadError ? err.message : UNREADABLE });
        const out = signedOut(err);
        if (!out && !(err instanceof UploadError && err.status === 0)) continue;
        // (the others would not get there either)
        for (const x of this.items)
          if (x.stage === "waiting")
            this.change(x.id, { stage: "failed", why: out ? SIGN_IN : NOT_SENT });
        return this.end(out);
      }
    }
  }
}

/** How many went how. */
export function countOf(items: UploadItem[]) {
  const of = (stage: UploadItem["stage"]) => items.filter((x) => x.stage === stage).length;
  return { added: of("added"), known: of("known"), failed: of("failed"), unfit: of("unfit") };
}
