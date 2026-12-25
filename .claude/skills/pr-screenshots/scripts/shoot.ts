// Takes each shot in plan.json on the before and after servers, with the same steps,
// and keeps the pairs that differ in shots/ (identical ones go to unchanged/).

import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Browser, Locator, Page } from "playwright-core";
import { PNG } from "pngjs@7.0.0";
import { baseUrl, currentRun, Exit, type Manifest, type Pair, readJson, type Run, type Side, SIDES, say, servers, writeJson } from "./common.ts";
import { launch, openPage, Runner, settle } from "./page.ts";
import { samePixels } from "./pixels.ts";
import { DEVICES, loadPlan, type Plan, type Shot } from "./plan.ts";
import { reset } from "./stage.ts";

export const usage = `Usage: pr-screenshots shoot [--only=<ids>]

Options:
  --only=<ids>   Take only these shots, by id, comma separated. The others stay as they are.`;

// Chrome can't take a shot much taller than this
const MAX_HEIGHT = 16_000;

// Dev-only widgets that would show up on one side and not the other
const HIDE_CSS = `#live-debugger-debug-button, [id^="live-debugger"], iframe[hidden] { display: none !important; }`;

/** What every shot needs. A reset keeps the ports, so the URLs hold for the whole run. */
type Shoot = { browser: Browser; run: Run; plan: Plan; urls: Record<Side, string> };

/**
 * Takes one side of the shot, as {view: file name}. Throws when the page or a step
 * fails, with where to see the page as it was, and keeps none of its files. The
 * close-up stands on its own: on the before side, its element may not be there yet.
 */
async function take({ browser, run, plan, urls }: Shoot, side: Side, shot: Shot, prefix: string) {
  const page = await openPage(browser, urls[side], plan, { device: shot.device });
  // A shot's own hide keeps its space, so the layout stays the same on both sides
  const style = shot.hide ? `${HIDE_CSS}\n${shot.hide.join(", ")} { visibility: hidden !important; }` : HIDE_CSS;
  const files: Record<string, string> = {};
  const save = async (view: string, target: Page | Locator, options = {}) => {
    const file = `${prefix}${view === "screen" ? "" : `-${view}`}-${side}.png`;
    await target.screenshot({ path: join(run.out, "shots", file), animations: "disabled", caret: "hide", style, ...options });
    files[view] = file;
  };
  const failed = join(run.out, "logs", `${prefix}-${side}-failed.png`);
  try {
    const response = await page.goto(urls[side] + shot.path);
    if (response && response.status() >= 400) throw new Error(`${shot.path} answered ${response.status()}`);
    await settle(page);
    await new Runner(page, urls[side]).run(shot.steps ?? []);
    // The mouse rests where the last click was, and a hover style or tooltip there
    // would show on one side only: move it to the corner, unless the plan ends on a hover
    if (!Object.hasOwn(shot.steps?.at(-1) ?? {}, "hover")) {
      await page.mouse.move(0, 0);
      await settle(page);
    }
    await save("screen", page);
    if (shot.full_page) {
      await growForPanels(page);
      await save("full", page, { fullPage: true });
      await page.setViewportSize(DEVICES[shot.device ?? "desktop"].viewport);
    }
  } catch (error) {
    await page.screenshot({ path: failed }).catch(() => {});
    for (const file of Object.values(files)) rmSync(join(run.out, "shots", file), { force: true });
    await page.context().close();
    throw new Error(`${(error as Error).message}\nThe page as it was: ${failed}`);
  }
  try {
    if (shot.element) await save("element", page.locator(shot.element).filter({ visible: true }).first());
  } catch (error) {
    if (side === "after") {
      await page.screenshot({ path: failed }).catch(() => {});
      throw new Error(`no close-up of ${shot.element}: ${(error as Error).message}\nThe page as it was: ${failed}`);
    }
  } finally {
    await page.context().close();
  }
  return files;
}

// Runs in the page: how much the panels that scroll on their own hide, such as an app's
// main panel beside a fixed sidebar. A full-page shot alone shows only what they show.
function hiddenInPanels() {
  let hidden = 0;
  for (const el of (globalThis as any).document.querySelectorAll("*")) {
    const overflow = (globalThis as any).getComputedStyle(el).overflowY;
    if (overflow === "auto" || overflow === "scroll") hidden = Math.max(hidden, el.scrollHeight - el.clientHeight);
  }
  return hidden;
}

/** Grows the window by what the scrolling panels hide, so the full-page shot shows it. */
async function growForPanels(page: Page) {
  const hidden = await page.evaluate(hiddenInPanels);
  if (hidden <= 0) return;
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({ width, height: Math.min(height + hidden, MAX_HEIGHT) });
  await settle(page);
}

/** Whether two screenshots look the same, apart from Chrome's noise. */
function same(a: string, b: string): boolean {
  const [bytesA, bytesB] = [readFileSync(a), readFileSync(b)];
  // Chrome encodes the same pixels to the same bytes: decode only when they differ
  return bytesA.equals(bytesB) || samePixels(PNG.sync.read(bytesA), PNG.sync.read(bytesB));
}

/** One view's before and after. An unchanged pair moves to unchanged/. */
function compare(view: string, before: string | undefined, after: string, out: string): Pair {
  if (!before) return { view, before: null, after, status: "new" };
  const [shots, unchanged] = [join(out, "shots"), join(out, "unchanged")];
  if (!same(join(shots, before), join(shots, after))) return { view, before, after, status: "changed" };
  for (const name of [before, after]) renameSync(join(shots, name), join(unchanged, name));
  return { view, before, after, status: "unchanged" };
}

async function shoot(context: Shoot, n: number, shot: Shot) {
  const { out } = context.run;
  const prefix = `${String(n).padStart(2, "0")}-${shot.id}`;
  say("blue", `${prefix}: ${shot.title}`);
  for (const folder of ["shots", "unchanged"]) {
    for (const old of readdirSync(join(out, folder))) {
      if (old.startsWith(`${prefix}-`)) rmSync(join(out, folder, old));
    }
  }
  if (shot.reset) await reset(context.run, SIDES);

  // Each side has its own server and database, so both take the shot at once.
  const [after, before] = await Promise.allSettled([
    take(context, "after", shot, prefix),
    shot.new ? {} : take(context, "before", shot, prefix),
  ]);
  if (after.status === "rejected") {
    throw new Exit(`${prefix}: the after side failed, fix the plan or the code: ${after.reason.message}`);
  }
  if (before.status === "rejected") {
    const reason = String(before.reason.message);
    // A server that doesn't answer, or a sign-in that fails, isn't a new page
    if (/net::ERR_|Signing in/.test(reason)) throw new Exit(`${prefix}: the before side can't be reached: ${reason}`);
    say("yellow", `${prefix}: no before, so it counts as new: ${reason}`);
  }
  const beforeFiles: Record<string, string> = before.status === "fulfilled" ? before.value : {};
  const pairs = Object.entries(after.value).map(([view, file]) => compare(view, beforeFiles[view], file, out));

  const changed = pairs.some((pair) => pair.status !== "unchanged");
  say(changed ? "green" : "blue", `${prefix}: ${pairs.map((pair) => `${pair.view} ${pair.status}`).join(", ")}`);
  return { n, id: shot.id, title: shot.title, caption: shot.caption ?? null, path: shot.path, pairs };
}

export async function main(argv: string[]) {
  const { values } = parseArgs({ args: argv, options: { only: { type: "string" } } });
  const run = currentRun();
  const plan = loadPlan(run.out);
  const state = servers(run.out);
  const only = values.only?.split(",");
  const unknown = only?.filter((id) => !plan.shots.some((shot) => shot.id === id)) ?? [];
  if (unknown.length) throw new Exit(`No shot in plan.json has the id ${unknown.join(", ")}.`);

  // A full shoot starts clean, so no file of a shot since renamed or dropped is left
  if (!only) for (const folder of ["shots", "unchanged"]) rmSync(join(run.out, folder), { recursive: true, force: true });
  for (const folder of ["shots", "unchanged", "logs"]) mkdirSync(join(run.out, folder), { recursive: true });
  const manifestPath = join(run.out, "manifest.json");
  const manifest = readJson<Manifest>(manifestPath) ?? {};
  const taken = new Map(only ? manifest.shots?.map((entry) => [entry.id, entry]) : []);
  // Saved after each shot, so the shots taken before one that fails still reach the PR
  const save = () => writeJson(manifestPath, { ...manifest, shots: plan.shots.flatMap((shot) => taken.get(shot.id) ?? []) });

  const browser = await launch();
  try {
    const context = { browser, run, plan, urls: { after: baseUrl(state, "after"), before: baseUrl(state, "before") } };
    for (const [i, shot] of plan.shots.entries()) {
      if (only && !only.includes(shot.id)) continue;
      taken.set(shot.id, await shoot(context, i + 1, shot));
      save();
    }
  } finally {
    await browser.close();
  }

  save();
  const kept = readdirSync(join(run.out, "shots")).filter((name) => name.endsWith(".png"));
  say("green", `${kept.length} files in ${join(run.out, "shots")}`);
  const missing = plan.shots.filter((shot) => !taken.has(shot.id)).map((shot) => shot.id);
  if (missing.length) say("yellow", `Not taken yet, so not in the PR: ${missing.join(", ")}. Take them with --only.`);
}
