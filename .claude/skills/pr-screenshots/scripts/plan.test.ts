import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { readJson, SCRIPTS_DIR } from "./common.ts";
import { checkPlan } from "./plan.ts";

const shot = { id: "a", title: "T", path: "/" };

describe("checkPlan", () => {
  test("accepts the example plan", () => {
    expect(checkPlan(readJson(join(SCRIPTS_DIR, "..", "plan.example.json"))!)).toEqual([]);
  });

  test("names unknown keys, missing ones and a bad id", () => {
    const plan = {
      shots: [{ id: "Bad Id", title: "T", path: "/", zoom: 2 }],
      video: { title: "V", path: "/" },
      speed: 2,
    };
    expect(checkPlan(plan)).toEqual([
      "the plan: unknown key 'speed'",
      "shot 1: 'id' must be lowercase words joined by hyphens",
      "shot 1: unknown key 'zoom'",
      "video: missing 'steps'",
    ]);
  });

  test("names a step that isn't one known key", () => {
    const steps = [{ tap: "#x" }, { click: "#a", hover: "#b" }, "click"];
    expect(checkPlan({ shots: [{ ...shot, steps }] })).toEqual([
      "shot 1, step 1: unknown step 'tap'",
      'shot 1, step 2: a step is one key, such as {"click": "#save"}',
      'shot 1, step 3: a step is one key, such as {"click": "#save"}',
    ]);
  });

  test("checks what each step takes", () => {
    const steps = [
      { fill: "#b" },
      { pause: "long" },
      { goto: "groups" },
      { click: "" },
      { press: "Escape" },
      { press: ["#search", "Enter"] },
      { fill: ["#search", ""] },
      { pause: 0 },
    ];
    expect(checkPlan({ shots: [{ ...shot, steps }] })).toEqual([
      "shot 1, step 1: 'fill' must be [selector, text]",
      "shot 1, step 2: 'pause' must be a whole number of milliseconds",
      "shot 1, step 3: 'goto' must be a path starting with /",
      "shot 1, step 4: 'click' must be a selector",
    ]);
  });

  test("checks the values of a shot's keys", () => {
    const bad = { ...shot, path: "groups", full_page: "yes", device: "tablet", steps: {} };
    expect(checkPlan({ shots: [bad, { ...shot, id: "b", caption: null, device: "phone" }] })).toEqual([
      "shot 1: 'path' must be a path starting with /",
      "shot 1: 'full_page' must be true or false",
      "shot 1: 'device' must be one of desktop, phone",
      "shot 1: 'steps' must be a list",
    ]);
  });

  test("checks the selectors a shot hides", () => {
    expect(checkPlan({ shots: [{ ...shot, hide: ["#clock", ".elapsed"] }] })).toEqual([]);
    expect(checkPlan({ shots: [{ ...shot, hide: "#clock" }, { ...shot, id: "b", hide: [""] }] })).toEqual([
      "shot 1: 'hide' must be a list of selectors",
      "shot 2: 'hide' must be a list of selectors",
    ]);
  });

  test("names an id used twice, a shot that isn't an object and a plan with no shots", () => {
    expect(checkPlan({ shots: [shot, shot] })).toEqual(["shot 2: id 'a' is used twice"]);
    expect(checkPlan({ shots: ["a"] })).toEqual(["shot 1 must be an object"]);
    expect(checkPlan({ shots: [] })).toEqual(["the plan: missing 'shots'"]);
  });
});
