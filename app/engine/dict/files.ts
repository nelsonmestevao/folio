// Parts of dictionaries that came from the server, and what was made of them here, kept in the browser. All of it can be had
// again, so when anything goes wrong it just isn't there. (The search's worker reads this too: no page in here.)

import type { Dict } from "./types.ts";

type Named = Pick<Dict, "id" | "v">;

const STORE = "files";
let opened: Promise<IDBDatabase> | null = null;
function open() {
  return (opened ||= new Promise((resolve, reject) => {
    const req = indexedDB.open("folio-dictionaries", 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = req.onblocked = () => reject(req.error || new Error("blocked"));
  }));
}
async function ask<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) {
  const store = (await open()).transaction(STORE, mode).objectStore(STORE);
  const req = work(store);
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export const keyOf = (d: Named, part: string | number) => `${d.id}/${d.v}/${part}`;

export async function get(d: Named, part: string | number): Promise<Blob | null> {
  try {
    return (await ask("readonly", (s) => s.get(keyOf(d, part)))) ?? null;
  } catch {
    return null;
  }
}

/** Keeps a part. What there is of an edition before it goes. */
export async function put(d: Named, part: string | number, blob: Blob) {
  try {
    await ask("readwrite", (s) => s.put(blob, keyOf(d, part)));
    const own = IDBKeyRange.bound(`${d.id}/`, `${d.id}/\uffff`);
    const keys = await ask("readonly", (s) => s.getAllKeys(own));
    const old = keys.filter((key) => !String(key).startsWith(`${d.id}/${d.v}/`));
    for (const key of old) await ask("readwrite", (s) => s.delete(key));
  } catch {
    // (no room: it is fetched again the next time)
  }
}
