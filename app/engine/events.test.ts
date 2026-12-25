import { expect, test } from "bun:test";

import { createState, remember } from "./events.ts";

type State = { count: number; name: string; light: { on: boolean; time: string } };
const start = (): State => ({ count: 0, name: "", light: { on: false, time: "" } });

test("whoever listens hears of a change, and of nothing else", () => {
  const state = createState(start());
  let told = 0;
  const stop = state.subscribe(() => told++);

  state.set({ count: 1 });
  state.set({ count: 1, name: "" });
  // (twice a second while a candle burns)
  state.set({ light: { on: false, time: "" } });
  expect(told).toBe(1);

  state.set({ light: { on: true, time: "" } });
  expect(told).toBe(2);
  stop();
  state.set({ count: 5 });
  expect(told).toBe(2);
  expect(state.get()).toEqual({ count: 5, name: "", light: { on: true, time: "" } });
});

test("a part that did not change stays the same object", () => {
  const state = createState(start());
  const { light } = state.get();
  state.set({ count: 1, light: { on: false, time: "" } });
  expect(state.get().light).toBe(light);
});

test("what is selected stays the same while it is equal, even if it is made anew each time", () => {
  const state = createState(start());
  const get = remember(state.get, (s) => ({ named: !!s.name, on: s.light.on }));
  const first = get();
  expect(get()).toBe(first);
  state.set({ count: 3 });
  expect(get()).toBe(first);
  state.set({ name: "Sea" });
  expect(get()).toEqual({ named: true, on: false });
});

test("lists are compared by what is in them", () => {
  const state = createState({ all: [1, 2] });
  const { all } = state.get();
  state.set({ all: [1, 2] });
  expect(state.get().all).toBe(all);
  state.set({ all: [1, 2, 3] });
  expect(state.get().all).toEqual([1, 2, 3]);
});
