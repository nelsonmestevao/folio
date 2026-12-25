// The browser code shoot and record share: opening a page for a device, signed in when
// the app needs it, waiting until it's ready for a screenshot, and playing a plan's
// steps on it.

import type { Browser, Locator, Page } from "playwright-core";
import { app } from "./app.ts";
import { Exit } from "./common.ts";
import { type Device, DEVICES, type Plan, type Step } from "./plan.ts";

// The nix shell's browsers launch only with the Playwright they come with. The project's
// flake.nix sets both, so the scripts and anything else that drives them agree.
const { PLAYWRIGHT_VERSION, PLAYWRIGHT_BROWSERS_PATH } = process.env;
if (!PLAYWRIGHT_VERSION || !PLAYWRIGHT_BROWSERS_PATH) {
  throw new Exit("PLAYWRIGHT_VERSION or PLAYWRIGHT_BROWSERS_PATH isn't set: run this in the project's nix shell (direnv, or `nix develop`).");
}
const { chromium } = await import(`playwright-core@${PLAYWRIGHT_VERSION}`);

// Chromium hints fonts at 1x, which spaces the letters of some web fonts unevenly
export const launch = (): Promise<Browser> => chromium.launch({ args: ["--font-render-hinting=none"] });

type PageOptions = { device?: Device; timeout?: number; video?: boolean };

/**
 * A page for the device in a context of its own, signed in on the server at url when
 * app.ts says how. Close its context when done.
 */
export async function openPage(browser: Browser, url: string, plan: Plan, options: PageOptions = {}) {
  const { device = "desktop", timeout = 8_000, video = false } = options;
  const context = await browser.newContext({
    ...DEVICES[device],
    // A shot asks for no motion, so a chart still growing or a fade still running can't
    // make the sides differ. The video keeps it.
    reducedMotion: video ? "no-preference" : "reduce",
    ...app.context,
  });
  context.setDefaultTimeout(timeout);
  await context.addInitScript(watch);
  const page = await context.newPage();
  // data-confirm asks window.confirm, which Playwright would cancel
  page.on("dialog", (dialog) => dialog.accept());
  try {
    await app.signIn?.(page, url, plan);
  } catch (error) {
    await context.close();
    throw error;
  }
  return page;
}

// Runs in the page, before the app's scripts. It notes what blocker() can't see in the
// page itself: a LiveView navigation on its way, an input whose change LiveView sends
// only after its phx-debounce, and requests in flight, such as Inertia visits and RPC
// calls, which a client-rendered page makes after it loads.
function watch() {
  const page = globalThis as any;
  page.__prshotsNavigating = false;
  page.__prshotsQuietAt = 0;
  page.__prshotsPending = 0;
  // LiveView's long-poll fallback keeps a request open for as long as the page lives
  const counts = (url: unknown) => !String(url).includes("/live/longpoll");
  const fetch = page.fetch;
  page.fetch = (input: any, ...rest: any[]) => {
    if (!counts(input?.url ?? input)) return fetch.call(page, input, ...rest);
    page.__prshotsPending++;
    return fetch.call(page, input, ...rest).finally(() => page.__prshotsPending--);
  };
  const { open, send } = page.XMLHttpRequest.prototype;
  page.XMLHttpRequest.prototype.open = function (this: any, method: string, url: unknown, ...rest: any[]) {
    this.__prshotsCounts = counts(url);
    return open.call(this, method, url, ...rest);
  };
  page.XMLHttpRequest.prototype.send = function (this: any, ...args: any[]) {
    if (this.__prshotsCounts) {
      page.__prshotsPending++;
      this.addEventListener("loadend", () => page.__prshotsPending--, { once: true });
    }
    return send.apply(this, args);
  };
  page.addEventListener("phx:page-loading-start", () => (page.__prshotsNavigating = true));
  page.addEventListener("phx:page-loading-stop", () => (page.__prshotsNavigating = false));
  page.document.addEventListener(
    "input",
    (event: any) => {
      const debounce = Number(event.target?.getAttribute?.("phx-debounce"));
      if (debounce > 0) page.__prshotsQuietAt = performance.now() + debounce + 50;
    },
    true,
  );
}

// Runs in the page: what it still waits for before a screenshot, or "" when nothing. Ready
// means no navigation, change or request on its way, LiveView connected or a
// client-rendered app drawn in #app, nothing loading or busy, no loading bar, images and
// fonts in.
function blocker(): string {
  const page = globalThis as any;
  const doc = page.document;
  if (page.__prshotsNavigating) return "a LiveView navigation";
  if (performance.now() < page.__prshotsQuietAt) return "an input's phx-debounce";
  if (page.__prshotsPending > 0) return `${page.__prshotsPending} request(s) in flight`;
  const root = doc.getElementById("app");
  if (root && !root.childElementCount) return "the app to draw in #app";
  if (doc.querySelector("[data-phx-main]:not(.phx-connected)")) return "LiveView to connect";
  const loading = ".phx-click-loading, .phx-submit-loading, .phx-change-loading, .phx-page-loading, [aria-busy='true']";
  const busy = doc.querySelector(loading);
  if (busy) return `${busy.tagName.toLowerCase()}${busy.id ? `#${busy.id}` : ""} to stop loading`;
  // topbar.js fades its loading bar out on a canvas, which getAnimations() can't see, and
  // hides the canvas once the bar is gone
  if ([...doc.querySelectorAll("body > canvas")].some((bar: any) => bar.style.display === "block")) return "the loading bar";
  // An image with loading="lazy" loads only once it's near the screen: one further away doesn't count
  const image = [...doc.images].find((img: any) => {
    if (img.complete) return false;
    const box = img.getBoundingClientRect();
    return img.loading !== "lazy" || (box.bottom > 0 && box.top < page.innerHeight && box.right > 0 && box.left < page.innerWidth);
  });
  if (image) return `the image ${image.currentSrc || image.src}`;
  return doc.fonts.status === "loaded" ? "" : "the fonts";
}

// Runs in the page: finite animations still running, such as a modal fading in.
// Spinners never end, so they don't count.
function animating() {
  return (globalThis as any).document
    .getAnimations()
    .some((a: any) => a.playState === "running" && Number.isFinite(a.effect?.getComputedTiming().endTime));
}

export async function settle(page: Page) {
  // LiveView's JS commands, such as a menu's JS.hide, start their transition a frame or
  // two after the click or key, and nothing in the page says one is on its way.
  await page.waitForTimeout(150);
  try {
    await page.waitForFunction(`(${blocker})() === ""`, undefined, { timeout: 15_000 });
  } catch (error) {
    const waiting = await page.evaluate(blocker).catch(() => "");
    throw waiting ? new Error(`the page didn't settle in 15 s: it still waits for ${waiting}`) : error;
  }
  const deadline = Date.now() + 5_000;
  while ((await page.evaluate(animating)) && Date.now() < deadline) await page.waitForTimeout(100);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}

/**
 * Plays a list of steps on the server at url. Each kind of step is a method. On video,
 * it moves a visible cursor and keeps a human pace.
 */
export class Runner {
  cursor: { x: number; y: number };

  constructor(
    readonly page: Page,
    readonly url: string,
    readonly video = false,
    readonly onCaption?: (text: string) => void,
  ) {
    const { width, height } = page.viewportSize()!;
    this.cursor = { x: width / 2, y: height / 2 };
  }

  async run(steps: Step[]) {
    for (const [i, step] of steps.entries()) {
      const [kind, value] = Object.entries(step)[0];
      try {
        await (this as any)[kind](value);
      } catch (error) {
        throw new Error(`step ${i + 1} ${JSON.stringify(step)}: ${(error as Error).message}`);
      }
    }
  }

  // --- The steps --------------------------------------------------------------

  async goto(path: string) {
    await this.page.goto(this.url + path);
    await this.afterAction();
  }

  click = (selector: string) => this.point(selector, (it) => it.click());
  check = (selector: string) => this.point(selector, (it) => it.check());
  hover = (selector: string) => this.point(selector, (it) => it.hover());
  select = ([selector, value]: [string, string]) => this.point(selector, (it) => it.selectOption(value));

  async fill([selector, text]: [string, string]) {
    if (this.video) return this.type([selector, text]);
    await this.locate(selector).fill(text);
    await this.afterAction();
  }

  /** Clicks the field and clears it, then types one key at a time. */
  async type([selector, text]: [string, string]) {
    await this.point(selector, async (it) => {
      await it.click();
      await it.fill("");
      await it.pressSequentially(text, { delay: this.video ? 60 : 0 });
    });
  }

  async press(key: string | [string, string]) {
    if (Array.isArray(key)) await this.locate(key[0]).press(key[1]);
    else await this.page.keyboard.press(key);
    await this.afterAction();
  }

  async wait_for(selector: string) {
    await this.locate(selector).waitFor({ state: "visible" });
    await settle(this.page);
  }

  async wait_for_text(text: string) {
    await this.page.getByText(text).filter({ visible: true }).first().waitFor({ state: "visible" });
    await settle(this.page);
  }

  async scroll_to(selector: string) {
    const behavior: ScrollBehavior = this.video ? "smooth" : "instant";
    await this.locate(selector).evaluate((el, behavior) => el.scrollIntoView({ behavior, block: "center" }), behavior);
    await this.page.waitForTimeout(this.video ? 900 : 100);
    await settle(this.page);
  }

  pause = (ms: number) => this.page.waitForTimeout(ms);

  /** On video only: shows the text in overlay.js's caption bar, and marks a chapter. */
  async caption(text: string) {
    if (!this.video) return;
    this.onCaption?.(text);
    await this.page.evaluate((text) => (globalThis as any).__prshots?.caption(text), text);
    await this.page.waitForTimeout(1_600);
  }

  async js(code: string) {
    await this.page.evaluate(code);
    await settle(this.page);
  }

  // --- What the steps share ---------------------------------------------------

  // The first match a user can see: a phone layout can keep a hidden copy of the desktop nav
  locate = (selector: string) => this.page.locator(selector).filter({ visible: true }).first();

  /** Glides to the element, then does the action on it. */
  async point(selector: string, action: (locator: Locator) => Promise<unknown>) {
    const locator = this.locate(selector);
    await this.glide(locator);
    await action(locator);
    await this.afterAction();
  }

  /** Waits for the page, and on video gives the viewer time to see what happened. */
  async afterAction() {
    await settle(this.page);
    if (this.video) await this.page.waitForTimeout(700);
  }

  /** On video, moves the mouse to the element's centre in real time, so hover styles show. */
  async glide(locator: Locator) {
    if (!this.video) return;
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    if (!box) return;
    const from = this.cursor;
    const to = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const frames = 36;
    for (let i = 1; i <= frames; i++) {
      const t = i / frames;
      const eased = t * t * (3 - 2 * t);
      await this.page.mouse.move(from.x + (to.x - from.x) * eased, from.y + (to.y - from.y) * eased);
      await this.page.waitForTimeout(16);
    }
    this.cursor = to;
    await this.page.waitForTimeout(250);
  }
}
