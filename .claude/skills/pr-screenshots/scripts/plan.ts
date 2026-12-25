// The plan: the shots and the video, written to plan.json in the run's folder, and the
// rules checkPlan holds it to. SKILL.md's table says what each key is for; app.ts can
// add keys of its own.

import { join } from "node:path";
import { app } from "./app.ts";
import { Exit, readJson } from "./common.ts";

/** One action, as an object with one key, such as {"click": "#save"}. */
export type Step = Record<string, any>;

export type Device = keyof typeof DEVICES;

export type Shot = {
  id: string;
  title: string;
  caption?: string | null;
  path: string;
  steps?: Step[];
  full_page?: boolean;
  element?: string;
  hide?: string[];
  reset?: boolean;
  new?: boolean;
  device?: Device;
};

export type Video = { title: string; caption?: string | null; path: string; steps: Step[]; device?: Device };

/** The shared keys, and any that app.ts adds. */
export type Plan = { shots: Shot[]; video?: Video; [key: string]: unknown };

// The browser a shot or the video runs in, desktop unless the plan says "device". The
// phone has touch, so the page gets pointer: coarse, as on a real phone.
export const DEVICES = {
  desktop: { viewport: { width: 1920, height: 1200 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

// --- The rules ----------------------------------------------------------------

/** What a value must be: the check, and the words for it in a problem. */
export type Rule = { must: string; holds: (value: any) => boolean };

const rule = (must: string, holds: (value: any) => boolean): Rule => ({ must, holds });

const isObject = (value: unknown) => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown) => typeof value === "string" && value !== "";
const isPair = (value: unknown) => Array.isArray(value) && value.length === 2 && isText(value[0]) && typeof value[1] === "string";

const text = rule("a text", isText);
const selector = rule("a selector", isText);
const path = rule("a path starting with /", (value) => typeof value === "string" && value.startsWith("/"));
const flag = rule("true or false", (value) => typeof value === "boolean");
const list = rule("a list", Array.isArray);

// What each step takes. The Runner in page.ts has a method for each.
const STEPS: Record<string, Rule> = {
  goto: path,
  click: selector,
  check: selector,
  hover: selector,
  scroll_to: selector,
  wait_for: selector,
  fill: rule("[selector, text]", isPair),
  type: rule("[selector, text]", isPair),
  select: rule("[selector, value]", isPair),
  press: rule("a key, or [selector, key]", (value) => isText(value) || isPair(value)),
  wait_for_text: text,
  pause: rule("a whole number of milliseconds", (value) => Number.isInteger(value) && value >= 0),
  caption: text,
  js: text,
};

// The keys of a shot and of the video, and what each takes
const caption = rule("a text", (value) => value === null || isText(value));
const device = rule(`one of ${Object.keys(DEVICES).join(", ")}`, (value) => Object.hasOwn(DEVICES, value));
const SHOT: Record<string, Rule> = {
  id: rule("lowercase words joined by hyphens", (value) => typeof value === "string" && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value)),
  title: text,
  caption,
  path,
  steps: list,
  full_page: flag,
  element: selector,
  hide: rule("a list of selectors", (value) => Array.isArray(value) && value.length > 0 && value.every(isText)),
  reset: flag,
  new: flag,
  device,
};
const VIDEO: Record<string, Rule> = { title: text, caption, path, steps: list, device };
const PLAN: Record<string, Rule> = { shots: list, video: rule("an object", isObject), ...app.planKeys };

// --- Checking ---------------------------------------------------------------------

export function loadPlan(out: string): Plan {
  const file = join(out, "plan.json");
  const plan = readJson<Plan>(file);
  if (!plan) throw new Exit(`No plan at ${file}: run \`pr-screenshots init\`, then write it.`);
  const problems = checkPlan(plan);
  if (problems.length) throw new Exit(`plan.json has problems:\n  - ${problems.join("\n  - ")}`);
  return plan;
}

/** What is wrong with the plan, one line each; none when it's fine. */
export function checkPlan(plan: Record<string, any>): string[] {
  const problems = checkObject(plan, PLAN, ["shots"], "the plan");
  const ids = new Set<string>();
  (Array.isArray(plan.shots) ? plan.shots : []).forEach((shot, i) => {
    const where = `shot ${i + 1}`;
    problems.push(...checkObject(shot, SHOT, ["id", "title", "path"], where));
    const id = shot?.id;
    if (typeof id === "string" && ids.has(id)) problems.push(`${where}: id '${id}' is used twice`);
    ids.add(id);
  });
  if (isObject(plan.video)) problems.push(...checkObject(plan.video, VIDEO, ["title", "path", "steps"], "video"));
  return problems;
}

// A required key is missing when it's left out, or when it's a list with nothing in it
const missing = (value: unknown) => value === undefined || (Array.isArray(value) && value.length === 0);

/** An object's problems: unknown keys, missing ones, values that break their rule, and its steps. */
function checkObject(object: any, rules: Record<string, Rule>, required: string[], where: string): string[] {
  if (!isObject(object)) return [`${where} must be an object`];
  const problems = required.filter((key) => missing(object[key])).map((key) => `${where}: missing '${key}'`);
  for (const [key, value] of Object.entries(object)) {
    if (!Object.hasOwn(rules, key)) problems.push(`${where}: unknown key '${key}'`);
    else if (!rules[key].holds(value)) problems.push(`${where}: '${key}' must be ${rules[key].must}`);
  }
  const steps: unknown[] = Array.isArray(object.steps) ? object.steps : [];
  steps.forEach((step, i) => problems.push(...checkStep(step, `${where}, step ${i + 1}`)));
  return problems;
}

function checkStep(step: any, where: string): string[] {
  const kinds = isObject(step) ? Object.keys(step) : [];
  if (kinds.length !== 1) return [`${where}: a step is one key, such as {"click": "#save"}`];
  const [kind] = kinds;
  if (!Object.hasOwn(STEPS, kind)) return [`${where}: unknown step '${kind}'`];
  return STEPS[kind].holds(step[kind]) ? [] : [`${where}: '${kind}' must be ${STEPS[kind].must}`];
}
