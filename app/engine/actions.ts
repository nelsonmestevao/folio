// What the interface can ask the engine for (events.ts), done with the engine's own parts.

import { setDefaultBinding } from "./binding.ts";
import type { EngineActions } from "./events.ts";
import { inkSettings } from "./ink.ts";
import type { App } from "./main.ts";
import { coverPic, spinePic } from "./pictures.ts";
import * as store from "./store.ts";
import { lastChoice } from "./textbook.ts";
import { sampleOf } from "./textsample.ts";
import type { BookMeta } from "./types.ts";

export function actionsOf(app: App): EngineActions {
  const { ui, reader } = app;
  const book = (id: string) =>
    app.metas.find((m) => m.id === id) ?? (reader.meta?.id === id ? reader.meta : undefined);
  /** Do something with a book. The panel shows at once what became of it. */
  const withBook = (id: string, work: (meta: BookMeta) => unknown) => {
    const meta = book(id);
    if (!meta) return;
    void work(meta);
    ui.syncPanel();
  };
  const bookPanel = () => ui.panelMode === "index" || ui.panelMode === "book";
  return {
    closeBook: () => (ui.consulting ? app.lexicon.putAway() : reader.close()),
    toggleBookmark: () => reader.toggleBookmark(),
    toggleMenu(menu) {
      if (menu === "light-pop") ui.lamp.toggle();
      else if (menu === "goto") ui.toggleGoto();
      else if (menu) ui.pop(menu);
      else ui.closePopovers();
    },
    toggleContents() {
      if (bookPanel()) ui.closePanel();
      else if (ui.reading) ui.openBook();
      else ui.openIndex();
    },
    toggleDetails() {
      if (ui.panelMode === "details") ui.closePanel();
      else ui.openDetails(app.currentMeta());
    },
    toggleSettings() {
      if (ui.panelMode === "settings") ui.closePanel();
      else ui.openSettings();
    },
    search: () => ui.openSearch(),
    openName() {
      if (ui.consulting) return ui.dictionaries.open();
      if (reader.isOpen) ui.openBook();
      else ui.openShelfPanel(app.shelf.row);
    },
    closePanel: () => ui.closePanel(),
    holdBar: (held) => ui.holdChrome(held),
    touchBar() {
      if (ui.reading) ui.pokeChrome();
    },

    setGroup: (group) => void app.setArrangement({ group }),
    setOrder(order) {
      const again = order === app.sort;
      void app.setArrangement(again ? { reverse: !app.reverse } : { order, reverse: false });
    },
    createShelf: (name) => void app.createShelf(name),
    moveShelf: (id, by) => app.moveShelf(id, by),
    openShelf(id) {
      const s = app.shelves.find((x) => x.id === id);
      if (!s) return;
      ui.closePopovers();
      app.goToShelf(s);
      ui.openShelfPanel({ shelfId: s.id, label: s.name });
    },
    goToBook(id) {
      ui.closePanel();
      if (reader.isOpen) app.openBookById(id);
      else app.selectBook(id);
    },
    removeBooks(ids) {
      ui.closePanel();
      void app.removeBooks(app.metas.filter((m) => ids.includes(m.id)));
    },
    removeBook(id) {
      const meta = book(id);
      ui.closePanel();
      if (meta) void app.removeBook(meta);
    },

    showSettings: (part) => ui.openSettings(part),
    setLibraryPaper(paper, final) {
      app.setLibraryPaper(paper, { final });
      ui.syncPanel();
    },
    setSounds(on) {
      app.sounds.set(on);
      ui.syncPanel();
    },
    setWears(on) {
      app.setLivingWear(on);
      ui.syncPanel();
    },
    setStrongThrough(on) {
      app.setStrongThrough(on);
      ui.syncPanel();
    },
    setNewBinding(kind) {
      setDefaultBinding(kind);
      ui.syncPanel();
    },
    saveBackup: () => void app.backUp(),
    pickBackup: () => app.pickBackup(),
    answerRestore: (answer) => app.answerRestore?.(answer),

    tapLight: (id) => ui.lamp.tap(id),
    setLight(id, key, value) {
      app.lighting.set(id, key, value);
      ui.lamp.sync();
    },
    followClock(id, on) {
      app.lighting.set(id, "clock", on);
      ui.lamp.sync();
    },
    lightCandle: (minutes) => ui.lamp.light(minutes),
    addCandleTime(minutes) {
      app.lighting.addCandleTime(minutes);
      ui.lamp.syncLight();
    },
    setDaylight(value) {
      app.lighting.daylight = value;
      ui.lamp.sync();
    },
    setDark(on) {
      app.lighting.dark = on;
      ui.lamp.sync();
    },
    setWall: (wall) => app.setWall(wall),
    setBoard(plank) {
      void app.setArrangement({ plank });
      ui.lamp.sync();
    },

    turnPage: (by) => void (by < 0 ? reader.prev() : reader.next()),
    goBack: () => reader.returnToFinger(),
    undo: () => void reader.undo(),
    redo: () => void reader.undo(true),
    toggleMagnifier: () => app.toggleMagnifier(),
    tapTool: (tool) => ui.tools.tap(tool),
    holdTool: (tool) => ui.tools.hold(tool),
    putToolBack: () => ui.tools.putBack(),
    showTray: () => ui.pokeChrome(4200),
    setInk: (tool, key, value) => inkSettings.set(tool, key, value),
    resetInk: (tool) => inkSettings.reset(tool),
    pageName: (page) => reader.pageName(page),
    chapterAt: (page) => ui.contents.chapterAt(page),
    pageCalled: (name, near, first) => reader.nums?.page(name, near, first) ?? null,
    jumpTo(page) {
      ui.toggleGoto(false);
      reader.goToPage(page);
    },
    numberPage(page, printed) {
      reader.numberPage(page, printed);
      ui.renamed();
    },

    postPicked: () => reader.postPicked(),
    copyPicked: () => ui.copyPicked(),
    markPicked: () => reader.markPicked("yellow"),
    underlinePicked: () => reader.underlinePicked(),
    postLine: () => reader.postLine(),
    dyeLine: (id) => reader.dyeLine(id),
    removeLine: () => reader.removeLine(),
    closeLine: () => void reader.dropLine(),
    keepWord: () => reader.keepWord(),
    findPicked() {
      const { pickedIn } = ui;
      const words = pickedIn.pickedText();
      pickedIn.dropPicked();
      if (words) ui.openSearch(words);
    },
    goToFlag: () => app.goToFlag(),

    lookUpPicked: () => void ui.dictionaries.lookUp(),
    openDictionaries() {
      if (ui.panelMode === "dictionaries") ui.closePanel();
      else ui.dictionaries.open();
    },
    lookInDictionaries: (query) => void ui.dictionaries.look(query),
    moreDictionaries: () => ui.dictionaries.more(),
    takeDictionary: (id) => void ui.dictionaries.take(id),
    openEntry: (dict, k) => void ui.dictionaries.openEntry(dict, k),
    preferDictionary: (id) => ui.dictionaries.prefer(id),
    chooseDictionary: (id) => void ui.dictionaries.choose(id),
    otherDictionaries: () => void ui.dictionaries.others(),
    closeChoice: () => void ui.dictionaries.closeChoice(),
    wordBefore: () => void app.lexicon.back(),
    otherWord: (at) => void app.lexicon.other(at),
    putDictionaryAway: () => app.lexicon.putAway(),

    styleNote: (hand, points) => reader.styleNote(hand, points),
    formatNote: (style, start, end) => reader.formatNote(style, start, end),
    typeWords: (text) => reader.typeWords(text),
    selectNote: (start, end) => reader.selectNote(start, end),
    dyeNote: (key, id) => reader.dyeNote(key, id),
    nudgeNote: (dx, dy, resize) => reader.nudgeNote(dx, dy, resize),
    grabNote: (x, y, resize) => reader.grabNote(x, y, resize),
    carryNote: (x, y) => reader.carryNote(x, y),
    layNote: (cancel) => reader.layNote(cancel),
    foldNote: () => reader.foldNote(),
    deleteNote: () => reader.deleteNote(),
    restoreNote: () => reader.restoreNote(),
    closeNote: () => void reader.finishTyping(),

    showPart: (part) => ui.contents.showPart(part),
    openIndex: () => ui.openIndex(),
    goToPage(page) {
      ui.closePanel();
      reader.goToPage(page);
    },
    lookFor: (words) => ui.contents.search(words),
    goOn: (words) => ui.contents.goOn(words),
    goToFind(at) {
      ui.closePanel();
      ui.contents.searched.goToFind(at);
    },
    moreFinds: (where) => ui.contents.more(where),
    stepFinds: (by) => ui.contents.searched.nextFind(by),
    endSearch: () => ui.contents.searched.endSearch(),
    thumb: (page) => reader.thumb(page),
    keepThumbs: (pages) => reader.forgetThumbs((n) => pages.has(n)),
    nameBookmark: (spread, name) => ui.contents.nameBookmark(spread, name),
    copyNotes: () => ui.contents.copyNotes(),
    openTyped: (key) => ui.contents.openTyped(key),

    renameShelf(id, name) {
      app.renameShelf(id, name);
      ui.syncPanel();
    },
    renameSection: (shelf, from, to) => void app.renameSection(shelf, from, to),
    removeShelf(id) {
      ui.closePanel();
      void app.deleteShelf(id);
    },
    startShelf(name) {
      const { id, name: label } = app.createShelf(name);
      ui.openShelfPanel({ shelfId: id, label });
    },

    openAt(id, page) {
      ui.closePanel();
      app.openBookById(id, page);
    },
    renameBook: (id, names) =>
      withBook(id, (meta) => {
        const title = names.title?.trim() || meta.title;
        const author = names.author?.trim() ?? (meta.author || "");
        if (title === meta.title && author === (meta.author || "")) return;
        void app.renameBook(meta, { title, author });
        ui.syncName();
      }),
    putOnShelf: (id, shelf) => withBook(id, (meta) => app.setBookShelf(meta, shelf)),
    putOnNewShelf: (id, name) =>
      withBook(id, (meta) => app.setBookShelf(meta, app.createShelf(name).id)),
    setSection: (id, name) => withBook(id, (meta) => app.setBookSection(meta, name)),
    setLook: (id, patch) => withBook(id, (meta) => app.setLook(meta, patch)),
    bindAll: (kind) => void app.setMaterialAll(kind),
    setPaper: (id, paper, final) =>
      withBook(id, (meta) => app.setBookPaper(meta, paper, { final })),
    exportBook: (id) => withBook(id, (meta) => app.exportBook(meta)),
    async picture(id, what, look, height) {
      const meta = book(id);
      if (!meta) return null;
      return (what === "cover" ? coverPic : spinePic)(app, meta, look, height);
    },

    pickFiles() {
      ui.closePopovers();
      app.pickFiles();
    },
    pickFolder() {
      ui.closePopovers();
      app.pickFolder();
    },
    openUploads: () => app.openUploads(),
    closeUploads: () => app.closeUploads(),
    dropUpload: (id) => app.uploads.drop(id),
    placeUploads: (shelf) => app.placeUploads(shelf),
    startUploads: (choice) => app.startUploads(choice),
    retryUploads: () => void app.uploads.retry(),
    lastChoice,
    sample(id, choice) {
      const file = app.uploads.fileOf(id);
      return file ? sampleOf(id, file, choice) : Promise.reject(new Error("The file is gone."));
    },

    sendNotes: store.sendNotes,
    goToNote({ bookId, page }) {
      ui.closePopovers();
      ui.closePanel();
      app.openBookById(bookId, page);
    },
    dropNote: ({ what, bookId, page }) => store.dropNote(what, bookId, page),
    takeOffer: () => ui.taken?.(true),
  };
}
