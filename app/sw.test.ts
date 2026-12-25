import { expect, test } from "bun:test";
import { join } from "node:path";

const source = await Bun.file(join(import.meta.dir, "../priv/static/sw.js")).text();

/** Runs sw.js with a fake `self` and `caches`, and lets it install and activate. */
async function wake(names: string[]) {
  const kept = new Set(names);
  const listeners: Record<string, (event: object) => void> = {};
  const calls: string[] = [];
  const self = {
    addEventListener: (type: string, run: (event: object) => void) => (listeners[type] = run),
    skipWaiting: async () => calls.push("skipWaiting"),
    registration: { unregister: async () => calls.push("unregister") },
  };
  const caches = {
    keys: async () => [...kept],
    delete: async (name: string) => kept.delete(name),
  };
  new Function("self", "caches", source)(self, caches);

  for (const type of ["install", "activate"]) {
    const work: Promise<unknown>[] = [];
    listeners[type]?.({ waitUntil: (promise: Promise<unknown>) => work.push(promise) });
    await Promise.all(work);
  }
  return { kept: [...kept], calls, listeners };
}

test("the old service worker's replacement deletes its caches and removes itself", async () => {
  const { kept, calls } = await wake(["folio-cdc3e2fcd869", "folio-old", "someone-else"]);

  expect(kept).toEqual(["someone-else"]);
  expect(calls).toEqual(["skipWaiting", "unregister"]);
});

test("it leaves every request to the network", async () => {
  const { listeners } = await wake([]);

  expect(Object.keys(listeners).sort()).toEqual(["activate", "install"]);
});
