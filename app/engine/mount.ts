// Puts the engine on the page: the canvas with the room, and the parts of the interface that are still the engine's own.
// The others are React (components/interface.tsx) and stand beside this element.

import { App } from "./main.ts";

declare global {
  interface Window {
    /** The app, for the console and for the tests */
    folio: App;
  }
}

// Icons and names: ui.ts
const PAGE = `
<canvas id="stage" aria-label="Bookshelf"></canvas>

<div id="finder" role="group" aria-label="What was found" hidden>
  <button type="button" class="ib" id="find-prev" data-i="left" data-n="The one before"></button>
  <button type="button" id="find-what"></button>
  <button type="button" class="ib" id="find-next" data-i="right" data-n="The next one"></button>
  <button type="button" class="ib" id="find-end" data-i="close" data-n="End the search"></button>
</div>

<nav id="tray" aria-label="Pages and tools" hidden>
  <div class="tray-pages">
    <button type="button" class="ib" id="rb-back" hidden></button>
    <button type="button" class="ib" id="rb-prev" data-i="left" data-n="Previous page"></button>
    <button type="button" id="rb-pages" aria-label="Go to a page"><span id="rb-left">1</span><i aria-hidden="true">–</i><span id="rb-right">2</span></button>
    <button type="button" class="ib" id="rb-next" data-i="right" data-n="Next page"></button>
  </div>
  <div class="tray-tools" role="group" aria-label="Tools">
    <button type="button" id="rb-pen" data-tool="pen" aria-pressed="false"></button>
    <button type="button" id="rb-pencil" data-tool="pencil" aria-pressed="false"></button>
    <button type="button" id="rb-yellow" data-tool="yellow" aria-pressed="false"></button>
    <button type="button" id="rb-pink" data-tool="pink" aria-pressed="false"></button>
    <button type="button" id="rb-eraser" data-tool="eraser" aria-pressed="false"></button>
  </div>
  <div class="tray-more">
    <button type="button" class="ib" id="rb-undo" data-i="undo" data-n="Undo" disabled></button>
    <button type="button" class="ib" id="rb-redo" data-i="redo" data-n="Redo" hidden></button>
    <button type="button" class="ib" id="rb-mag" data-i="glass" data-n="Reading glass" aria-pressed="false"></button>
  </div>
</nav>
<button type="button" id="tray-mini" aria-label="Tools"></button>

<div class="pop" id="light-pop" aria-label="Light and room" hidden>
  <div class="lights" id="lp-lights" role="group" aria-label="Lights"></div>
  <div id="lp-more"></div>
  <div class="line" id="lp-page"><div id="lp-day"></div><button type="button" class="ib toggle" id="lp-dark" data-i="moon" data-n="Dark pages" aria-pressed="false"></button></div>
  <div class="room">
    <div class="swatches" id="lp-wall" role="radiogroup" aria-label="Wall"></div>
    <div class="swatches s" id="lp-board" role="radiogroup" aria-label="Board"></div>
  </div>
</div>

<div class="pop" id="goto" aria-label="Go to a page" hidden>
  <div class="goto-track"><input type="range" id="goto-range" min="1" max="2" value="1" aria-label="Page"><div id="goto-flags" aria-hidden="true"></div></div>
  <div class="goto-num"><input type="text" id="goto-num" inputmode="numeric" enterkeyhint="go" autocomplete="off" aria-label="Page"><span id="goto-of"></span></div>
  <label class="goto-own"><span>Printed on this page</span><input type="text" id="goto-own" inputmode="numeric" enterkeyhint="done" autocomplete="off"></label>
</div>

<div class="pop" id="picked" role="group" aria-label="These words" hidden>
  <button type="button" class="ib" data-act="copy" data-i="copy" data-n="Copy"></button>
  <button type="button" class="ib" data-mark="yellow"><i class="dot"></i></button>
  <button type="button" class="ib" data-mark="pink"><i class="dot"></i></button>
  <button type="button" class="ib" data-act="find" data-i="loupe" data-n="Find in this book"></button>
</div>

<div class="pop" id="ink-pop" aria-label="Tool" hidden></div>

<aside class="panel" id="panel" hidden>
  <div class="panel-head"><h2 id="panel-name"></h2><div class="panel-tools" id="panel-tools"></div><button type="button" class="ib" id="panel-close" data-i="close" data-n="Close"></button></div>
  <div class="panel-body" id="panel-body"></div>
</aside>

<button type="button" id="flag-tip" hidden></button>
<input type="file" id="file-input" accept="application/pdf,.pdf,application/epub+zip,.epub,text/plain,.txt,.md" multiple hidden>
<input type="file" id="folder-input" webkitdirectory multiple hidden>
<input type="file" id="backup-input" accept=".zip,application/zip" hidden>
`;

let app: App | null = null;

/** Start Folio inside `root`. There is one a page: React may ask twice in development, and gets the same one. */
export function mount(root: HTMLElement) {
  if (app) return app;
  root.innerHTML = PAGE;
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
