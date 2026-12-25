// What the interface can ask the engine for (events.ts), done with the engine's own parts.

import type { EngineActions } from "./events.ts";
import type { App } from "./main.ts";
import * as store from "./store.ts";
import { lastChoice } from "./textbook.ts";
import { sampleOf } from "./textsample.ts";

export function actionsOf(app: App): EngineActions {
  const { ui, reader } = app;
  const bookPanel = () => ui.panelMode === "index" || ui.panelMode === "book";
  return {
    closeBook: () => reader.close(),
    toggleBookmark: () => reader.toggleBookmark(),
    toggleMenu(menu) {
      if (menu === "light-pop") ui.toggleLightPop();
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
      else void ui.openDetails(app.currentMeta());
    },
    toggleSettings() {
      if (ui.panelMode === "settings") ui.closePanel();
      else ui.openSettings();
    },
    search: () => ui.openSearch(),
    openName() {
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
