// Puts the engine on the page: the canvas with the room, and the fields that ask the browser for files. The interface over
// them is React (components/interface.tsx) and stands beside this element.

import { App } from "./main.ts";

declare global {
  interface Window {
    /** The app, for the console and for the tests */
    folio: App;
  }
}

const BOOKS = "application/pdf,.pdf,application/epub+zip,.epub,text/plain,.txt,.md";

/** (Out of sight: a button asks for it, and main.ts listens.) */
function fileField(id: string, accept = "") {
  const field = document.createElement("input");
  field.type = "file";
  field.id = id;
  field.accept = accept;
  field.hidden = true;
  return field;
}

function parts() {
  const stage = document.createElement("canvas");
  stage.id = "stage";
  stage.setAttribute("role", "img");
  stage.setAttribute("aria-label", "Bookshelf");
  const files = fileField("file-input", BOOKS);
  const folder = fileField("folder-input");
  files.multiple = folder.multiple = folder.webkitdirectory = true;
  return [stage, files, folder, fileField("backup-input", ".zip,application/zip")];
}

let app: App | null = null;

/** Start Folio inside `root`. There is one a page: React may ask twice in development, and gets the same one. */
export function mount(root: HTMLElement) {
  if (app) return app;
  root.replaceChildren(...parts());
  app = new App();
  window.folio = app;
  app.init().catch((err) => {
    console.error(err);
    const p = document.createElement("p");
    p.style.cssText = "position:fixed;left:16px;bottom:60px;font:12px monospace";
    p.textContent = `Could not start: ${err.message || err}`;
    document.body.append(p);
  });
  return app;
}
