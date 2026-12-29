// A search through all the text of the dictionary that lies on the desk by itself: search-worker.ts goes through its volumes, and
// what it finds is put together here, in the order of the book, while it comes. To the interface it is what a book's search is
// (words.ts: { q, hits, at }), but that there is more of it from one moment to the next.
import * as library from "./library.ts";
import type { Dict, Head } from "./types.ts";

/** A place in a dictionary: its volume, and the page of that */
export type At = { vol: number; n: number };
/** What was found: letters a … b of a page, the entry they stand in (or a heading), and the words about them */
export type DictHit = At & {
  a: number;
  b: number;
  k: number | string;
  round: [string, string, string];
};
/** A search, as the reader and the interface read it. at: the find you are at; before: how many stand before the page it began at */
export type Search = {
  q: string;
  hits: DictHit[];
  at: number;
  dict: Dict;
  before: number;
  from: At;
  done: number;
  more: boolean;
  over: boolean;
  lacks?: boolean;
  here?: boolean;
};
export type ToSearch =
  | { turn: number; q?: undefined; file?: undefined }
  | {
      turn: number;
      dict: Pick<Dict, "id" | "v">;
      vols: Head["vols"];
      q: string;
      at: At;
      most: number;
      file?: undefined;
    }
  | { vol: number; file: Blob | null };
export type FromSearch =
  | { want: number }
  | {
      want?: undefined;
      turn: number;
      hits: DictHit[];
      done: number;
      more?: boolean;
      error?: undefined;
    }
  | { want?: undefined; turn: number; error: string };

const MOST = 10000; // finds
const OFTEN = 150; // ms: the list isn't told of every few

export class Searcher {
  dict: Dict;
  head: Head;
  tell: (search: Search) => void;
  fail: (error: Error) => void;
  turn = 0;
  search: Search | null = null;
  worker: Worker;
  wait: ReturnType<typeof setTimeout> | 0 = 0;

  /** tell(search): there is more. fail(error): a volume can't be had. */
  constructor(
    dict: Dict,
    head: Head,
    tell: (search: Search) => void,
    fail: (error: Error) => void,
  ) {
    this.dict = dict;
    this.head = head;
    this.tell = tell;
    this.fail = fail;
    this.worker = new Worker("/assets/dictionary.js", { type: "module" });
    this.worker.onmessage = ({ data }: MessageEvent<FromSearch>) => this.heard(data);
    this.worker.onerror = (e) => {
      e.preventDefault();
      this.heard({ turn: this.turn, error: e.message || "search" });
    };
  }

  /** Look for q, from this place on. An earlier search ends. */
  look(q: string, at: At) {
    const { dict, head } = this;
    clearTimeout(this.wait);
    this.wait = 0;
    // (at: the find you are at; before: so many of them stand before the page it began at)
    this.search = {
      q,
      hits: [],
      at: -1,
      dict,
      before: 0,
      from: at,
      done: 0,
      more: false,
      over: false,
    };
    this.send({
      turn: ++this.turn,
      dict: { id: dict.id, v: dict.v },
      vols: head.vols,
      q,
      at,
      most: MOST,
    });
    return this.search;
  }
  send(message: ToSearch) {
    this.worker.postMessage(message);
  }
  stop() {
    this.search = null;
    this.send({ turn: ++this.turn });
    clearTimeout(this.wait);
    this.wait = 0;
  }
  leave() {
    this.stop();
    this.worker.terminate();
  }

  heard(data: FromSearch) {
    if (data.want !== undefined) {
      const { want } = data;
      library.part(this.dict, want + 1).then(
        (file) => this.send({ vol: want, file }),
        (e: Error) => {
          this.send({ vol: want, file: null });
          if (!this.search) return;
          this.search.lacks = true; // (asked again, it is looked through once more)
          this.fail(e);
        },
      );
      return;
    }
    const s = this.search;
    if (!s || data.turn !== this.turn) return;
    if (data.error !== undefined) {
      s.over = true;
      this.fail(new Error(data.error));
    } else {
      this.add(s, data.hits);
      s.done = data.done;
      s.more = !!data.more;
      s.over = s.more || s.done >= 1;
    }
    // the first at once; if there are only some before the page you are at, those after it are waited for a little (the list opens there)
    const now = () => {
      this.wait = 0;
      if (this.search === s) this.tell(s);
    };
    const here = s.hits.length > s.before;
    if (s.over || (here && !s.here)) {
      clearTimeout(this.wait);
      now();
    } else this.wait ||= setTimeout(now, here ? OFTEN : 4 * OFTEN);
    s.here = here;
  }

  /** They come from the page it began at on, to the end of the last volume, and then from the beginning. */
  add(s: Search, hits: DictHit[]) {
    if (!hits.length) return;
    const all = s.hits;
    const comes = (a: At, b: At) => a.vol < b.vol || (a.vol === b.vol && a.n < b.n);
    let at = 0;
    let end = all.length;
    while (at < end) {
      const m = (at + end) >> 1;
      if (comes(all[m], hits[0])) at = m + 1;
      else end = m;
    }
    all.splice(at, 0, ...hits);
    s.before += hits.filter((h) => comes(h, s.from)).length;
    if (s.at >= at) s.at += hits.length;
  }
}
