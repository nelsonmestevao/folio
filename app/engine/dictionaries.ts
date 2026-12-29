// Dictionaries to choose from: a few beside the word that is held, when none on the server fits or another is wanted; and
// all of them, with a field to type a word in, in a panel of their own. dict/library.ts knows them, lexicon.ts opens them.

import { QueryObserver } from "@tanstack/query-core";

import { fetchDictionary } from "../lib/mutations.ts";
import { dictionariesQuery, ServerError } from "../lib/queries.ts";
import type { ServerDictionary } from "../lib/queries.ts";
import { queryClient } from "../lib/query-client.ts";
import * as library from "./dict/library.ts";
import type { Suited } from "./dict/library.ts";
import type { Dict } from "./dict/types.ts";
import { engineState, spots } from "./events.ts";
import type { UI } from "./interface.ts";
import type { ScreenBox } from "./place.ts";
import * as store from "./store.ts";

const SOME = 4; // beside a word
const PAGE = 60; // rows laid out at a time
const ASKED = 5; // so many are asked while a word is typed

/** A dictionary to choose. */
export type DictRow = {
  id: string;
  label: string;
  /** How many words it explains, and how large it is (MB) */
  words: number;
  mb: number;
  /** none: the server doesn't have it yet; coming: it fetches it, `share` (percent) is there */
  state: "ready" | "coming" | "failed" | "none";
  share: number;
  /** Words are looked up in this one; null: it is the only one for its language */
  first: boolean | null;
};
/** Beside a word: which dictionary? `now`: the one that is open */
export type ChoiceView = { word: string; rows: DictRow[]; now: string | null };
/** All of them, and words that begin as what was typed does. */
export type DictionariesView = {
  query: string;
  entries: { dict: string; label: string; k: number; word: string }[];
  rows: DictRow[];
  more: boolean;
  /** null: not known yet; "away": the list could not be loaded */
  state: "ready" | "away" | null;
};

const names = new Map<string, string>();
/** What a language calls itself. */
function nameOfIts(code: string) {
  let name = names.get(code);
  if (name === undefined) {
    try {
      name = new Intl.DisplayNames([code], { type: "language", fallback: "none" }).of(code) ?? "";
    } catch {
      name = "";
    }
    names.set(code, name);
  }
  return name;
}
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const hays = new WeakMap<Dict, string[]>();
function hayOf(d: Dict) {
  let hay = hays.get(d);
  if (!hay) {
    const all = `${d.label} ${d.title} ${d.name} ${d.code} ${nameOfIts(d.code)} dictionary`;
    hays.set(d, (hay = plain(all).split(/[\s–-]+/)));
  }
  return hay;
}

export class Dictionaries {
  private readonly ui: UI;
  /** What the server has, while somebody chooses */
  private watch: (() => void) | null = null;
  private server = new Map<string, ServerDictionary>();
  /** The choice beside a word: what to look up, and in which */
  private asked: { word: string; dicts: Dict[]; held: object | null } | null = null;
  /** The panel's rows, and how many of them are laid out */
  private listed: Dict[] = [];
  private laid = PAGE;
  private turn = 0;
  /** Opened as soon as the server has it */
  private wanted: { id: string; word: string | null } | null = null;

  constructor(ui: UI) {
    this.ui = ui;
  }
  private get lexicon() {
    return this.ui.app.lexicon;
  }
  private get reader() {
    return this.ui.app.reader;
  }

  // =============================================================== beside a word
  /** The word in your hand, in the dictionary that fits. If none does, or several do, you are asked. */
  async lookUp() {
    const { reader: r, lexicon } = this;
    const { picked } = r;
    const word = r.pickedWord();
    if (!picked || !word) return;
    try {
      const { dict, all } = await lexicon.suited(word, r.pickedAround());
      if (r.picked !== picked) return;
      if (dict) return void (await this.openAt(dict, word));
      if (!all.length) return this.ui.toast("There is no dictionary for this script", 3000);
      this.ask(word, all, picked);
    } catch (error) {
      this.failed(error);
    }
  }

  /** The dictionary lies there, and another word of your book is held: looked up at once, if any here has it. */
  async lookAgain() {
    const { reader: r, lexicon } = this;
    const { picked } = r;
    const word = r.pickedWord();
    const now = lexicon.at;
    try {
      if (now && lexicon.leads(word)) return void (await this.openAt(now.dict, word));
      const { dict } = await lexicon.suited(word, r.pickedAround());
      if (r.picked !== picked) return;
      if (dict && (await this.openAt(dict, word))) return;
    } catch (error) {
      this.failed(error);
    }
    if (picked && r.picked === picked) this.ui.showPicked();
  }

  /** Open one at a word of your book. → is it open? */
  private async openAt(dict: Dict, word: string) {
    const { reader: r, lexicon, ui } = this;
    const { picked } = r;
    const [opened, end] = this.loading(dict);
    try {
      const ok = await lexicon.lookUp(dict, word, opened, () => r.picked === picked);
      if (ok && r.picked === picked) r.dropPicked();
      if (ok) this.closeChoice();
      else if (r.picked === picked) ui.toast(`“${word}” is not in this dictionary`, 3000);
      return ok;
    } finally {
      end();
    }
  }

  /** A line at the foot of the screen, while it comes from the server. */
  private loading(dict: Dict): [(share: number) => void, () => void] {
    let said = false;
    const step = (share: number) => {
      if (share >= 1) return;
      said = true;
      this.ui.toast(`Loading ${dict.label}`, 60_000, share);
    };
    const end = () => {
      const { toast } = engineState.get();
      if (said && toast.on && toast.done !== null) this.ui.hideToast();
    };
    return [step, end];
  }

  /** The other dictionaries for the word that is open. */
  async others() {
    const { lexicon, ui } = this;
    const { at } = lexicon;
    if (!at) return;
    try {
      const { all } = await lexicon.suited(at.form, lexicon.around);
      if (lexicon.on && lexicon.at === at) this.ask(at.form, all, null);
    } catch (error) {
      ui.closePopovers();
      this.failed(error);
    }
  }

  /** A few to choose from: those that suit nearly as well as the best, and what is here. */
  private ask(word: string, all: Suited[], held: object | null) {
    this.ui.closePopovers();
    const told = all.some((q) => q.k > 0);
    const fit = all.filter((q) => q.k >= 0.6 || !told);
    const some = [...all.filter((q) => q.here && fit.includes(q)), ...fit.filter((q) => !q.here)];
    const rest = all.filter((q) => q.here && !fit.includes(q));
    this.asked = { word, dicts: [...some, ...rest].slice(0, SOME).map((q) => q.d), held };
    this.attend();
    this.sync();
  }

  /** True if there was one. */
  closeChoice() {
    if (!this.asked) return false;
    this.asked = null;
    this.wanted = null;
    engineState.set({ choice: null });
    this.leaveOff();
    return true;
  }

  /** One of those beside the word. */
  async choose(id: string) {
    const { asked, lexicon } = this;
    const dict = asked?.dicts.find((d) => d.id === id);
    if (!asked || !dict) return;
    if (this.stateOf(dict) !== "ready") return this.add(dict, asked.word);
    try {
      const ok = asked.held
        ? await this.openAt(dict, asked.word)
        : await this.consult(dict, asked.word);
      if (!ok) return;
      lexicon.choose(dict, true);
      lexicon.setDefault(dict); // (asked once: from now on it is this one)
      this.closeChoice();
    } catch (error) {
      this.failed(error);
    }
  }

  // =============================================================== all of them, and a word to look up
  open() {
    this.laid = PAGE;
    engineState.set({
      dictionaries: { query: "", entries: [], rows: [], more: false, state: null },
    });
    this.ui.showPanel("dictionaries");
    this.attend();
    void this.look("");
  }
  /** The panel is shut. */
  shut() {
    this.turn++;
    this.wanted = null;
    this.lexicon.rest();
    this.leaveOff();
  }

  /** What stands in the field: words that begin so, and dictionaries that are called so. Nothing: all of them. */
  async look(query: string) {
    const { lexicon } = this;
    const turn = ++this.turn;
    const now = () => turn === this.turn && this.ui.panelMode === "dictionaries";
    const words = query.trim();
    const say = (patch: Partial<DictionariesView>) => {
      const was = engineState.get().dictionaries;
      if (was) engineState.set({ dictionaries: { ...was, query, ...patch } });
    };
    this.laid = PAGE;
    try {
      const all = await library.index();
      if (!all.length) return void (now() && say({ entries: [], rows: [], state: "away" }));
      const usable = await library.usable();
      const here = new Set(usable.map((d) => d.id));
      let list = this.called(all, here, words);
      let entries: DictionariesView["entries"] = [];
      if (words) {
        const last = lexicon.chosen;
        const rank = (d: Dict) => (last.includes(d.id) ? last.indexOf(d.id) : 99);
        const script = library.scriptOf(words);
        // (many a dictionary in other letters knows its words in ours as well: logos, wulfs)
        const own = (d: Dict) => Number(d.scripts.includes(script));
        const mine = usable
          .filter((d) => own(d) || script === "Latin")
          .sort((a, b) => own(b) - own(a) || rank(a) - rank(b) || b.n - a.n)
          .slice(0, ASKED);
        const found = await lexicon.begins(mine, words, mine.length > 1 ? 6 : 12);
        entries = found.map(({ dict, k, word }) => ({
          dict: dict.id,
          label: dict.label,
          k,
          word,
        }));
        // (none has it, and none is called so: those that may)
        if (!entries.length && !list.length)
          list = (await library.likely(words)).slice(0, 6).map((q) => q.d);
      }
      if (!now()) return;
      this.listed = list;
      say({ entries, state: "ready" });
      this.sync();
    } catch (error) {
      console.warn("dictionaries", error);
      if (now()) say({ entries: [], rows: [], state: "away" });
    }
  }

  /** Those whose language, title or code has these words; what is here first, and those of a language together. */
  private called(all: Dict[], here: Set<string>, words: string) {
    const parts = plain(words).split(/\s+/).filter(Boolean);
    const list = all.filter((d) => parts.every((p) => hayOf(d).some((x) => x.startsWith(p))));
    const rank = (d: Dict) =>
      (here.has(d.id) ? 2 : 0) + (parts.length && plain(d.name).startsWith(parts[0]) ? 1 : 0);
    list.sort((a, b) => rank(b) - rank(a) || (b.first ?? 0) - (a.first ?? 0) || b.n - a.n);
    const place = new Map<string, number>();
    list.forEach((d, i) => here.has(d.id) && !place.has(d.code) && place.set(d.code, i));
    const at = new Map(list.map((d, i) => [d, here.has(d.id) ? place.get(d.code)! : i]));
    return list.sort((a, b) => at.get(a)! - at.get(b)!);
  }

  /** The list was scrolled to its end. */
  more() {
    this.laid += PAGE;
    this.sync();
  }

  /** One of the panel's: opened at a word, or where it was last; or fetched. */
  async take(id: string) {
    const dict = this.listed.find((d) => d.id === id);
    if (!dict) return;
    const view = engineState.get().dictionaries;
    // (offered for the word that was typed, not for its own name)
    const typed = view?.query.trim() ?? "";
    const word = typed && !this.called([dict], new Set(), typed).length ? typed : null;
    if (this.stateOf(dict) !== "ready") return this.add(dict, word);
    try {
      await this.consult(dict, word);
    } catch (error) {
      this.failed(error);
    }
  }

  /** An entry in the panel. */
  async openEntry(id: string, k: number) {
    try {
      const dict = (await library.usable()).find((d) => d.id === id);
      if (dict) await this.consult(dict, { places: [k] });
    } catch (error) {
      this.failed(error);
    }
  }

  private async consult(dict: Dict, what: string | { places: number[] } | null) {
    const { lexicon, ui } = this;
    const [step, end] = this.loading(dict);
    try {
      let ok = await lexicon.lookUp(dict, what, step);
      if (!ok && typeof what === "string") ok = await lexicon.lookUp(dict, null, step);
      if (!ok) return false;
      lexicon.choose(dict);
      if (ui.panelMode === "dictionaries") ui.closePanel();
      ui.syncName();
      return true;
    } finally {
      end();
    }
  }

  /** Of several for a language: words are looked up in this one. */
  prefer(id: string) {
    const dict = this.listed.find((d) => d.id === id);
    if (!dict) return;
    this.lexicon.setDefault(dict);
    this.sync();
  }

  // =============================================================== one that the server doesn't have yet
  /** The server fetches it, for everyone. word: what it opens at once it is there. */
  private async add(dict: Dict, word: string | null) {
    const { ui } = this;
    if (store.me() === null) return ui.askSignIn("Sign in to add a dictionary");
    this.wanted = { id: dict.id, word };
    if (this.stateOf(dict) === "coming") return;
    try {
      await fetchDictionary(dict.id);
    } catch (error) {
      this.wanted = null;
      if (error instanceof ServerError && error.status === 401)
        return ui.askSignIn("Sign in again to add a dictionary");
      console.warn("dictionary", error);
      ui.toast("The dictionary could not be added. Try again.", 4000);
    }
  }

  private stateOf({ id }: Dict): DictRow["state"] {
    const its = this.server.get(id);
    if (!its) return "none";
    return its.state === "fetching" ? "coming" : its.state;
  }

  /** Hear how far the server is, while somebody looks. */
  private attend() {
    if (this.watch) return;
    const observer = new QueryObserver(queryClient, dictionariesQuery);
    const heard = (data: ServerDictionary[] | undefined) => {
      if (!data) return;
      this.server = new Map(data.map((d) => [d.id, d]));
      this.sync();
      this.arrived();
    };
    this.watch = observer.subscribe(({ data }) => heard(data));
    heard(observer.getCurrentResult().data);
  }
  private leaveOff() {
    if (this.asked || this.ui.panelMode === "dictionaries") return;
    this.watch?.();
    this.watch = null;
  }

  /** The one that was asked for is there: open it. */
  private arrived() {
    const { wanted } = this;
    const its = wanted && this.server.get(wanted.id);
    if (!wanted || !its || its.state === "fetching") return;
    this.wanted = null;
    if (its.state === "failed")
      return this.ui.toast("The dictionary could not be fetched. Try again.", 4000);
    if (this.asked) return void this.choose(wanted.id);
    if (wanted.word) return void this.take(wanted.id);
    this.ui.toast("The dictionary is ready", 2200);
  }

  private row(d: Dict): DictRow {
    const its = this.server.get(d.id);
    const state = this.stateOf(d);
    const alike = this.listed.filter((x) => x.code === d.code && this.stateOf(x) === "ready");
    const several = state === "ready" && alike.length > 1;
    return {
      id: d.id,
      label: d.label,
      words: d.n,
      mb: Math.max(1, Math.round(library.sizeOf(d) / 1e6)),
      state,
      share: its && its.size ? Math.round((100 * its.fetched) / its.size) : 0,
      first: several ? this.lexicon.defaultOf(d.code) === d.id : null,
    };
  }

  private sync() {
    const { asked, lexicon, ui } = this;
    if (asked) {
      const rows = asked.dicts.map((d) => ({ ...this.row(d), first: null }));
      const now = lexicon.on ? (lexicon.at?.dict.id ?? null) : null;
      engineState.set({ choice: { word: asked.word, rows, now } });
    }
    const { dictionaries } = engineState.get();
    if (ui.panelMode !== "dictionaries" || dictionaries?.state !== "ready") return;
    const rows = this.listed.slice(0, this.laid).map((d) => this.row(d));
    const more = this.laid < this.listed.length;
    engineState.set({ dictionaries: { ...dictionaries, rows, more } });
  }

  // =============================================================== the bar over an open one
  /** Other words of the same form, the way back, other dictionaries. box: where it lies. */
  show(view: LexiconView | null, box?: ScreenBox) {
    if (box) spots.set({ lexicon: box });
    engineState.set({ lexicon: view });
    if (!view && this.asked && !this.asked.held) this.closeChoice();
  }

  private failed(error: unknown) {
    this.lexicon.failed(error);
  }
}

/** What stands over an open dictionary. */
export type LexiconView = {
  label: string;
  /** The words that what you looked up may be of, and the one that is open */
  words: string[];
  at: number;
  /** There is a word to go back to */
  back: boolean;
  /** Another dictionary may have it too */
  others: boolean;
  /** No book of yours is open */
  alone: boolean;
};
