import { afterEach, expect, test } from "bun:test";

import {
  bookmarksServer,
  failureOf,
  importParts,
  marksFromBackup,
  notesServer,
  openStores,
} from "./notes";
import type { AshRpcError } from "./rpc";
import type { Stroke } from "./strokes";

const real = globalThis.fetch;
globalThis.document ??= { querySelector: () => null } as unknown as Document;
afterEach(() => {
  globalThis.fetch = real;
});
const answer = (body: unknown, status = 200) => {
  globalThis.fetch = (async () => Response.json(body, { status })) as unknown as typeof fetch;
};
const error = (type: string, fields: string[] = [], message = "is wrong"): AshRpcError => ({
  type,
  message,
  shortMessage: "",
  vars: {},
  fields,
  path: [],
});
const status = (code: number) => ({ ...error("network_error"), details: { statusCode: code } });

test("a wrong token, an ended session and nobody signed in all ask to sign in", () => {
  for (const e of [status(401), status(403), error("forbidden")])
    expect(failureOf([e])).toEqual({ ok: false, why: "signed-out" });
});

test("what may pass is tried again", () => {
  for (const e of [status(500), status(502), status(429), status(408), error("internal_error")])
    expect(failureOf([e])).toEqual({ ok: false, why: "later", odd: true }); // (others may do)
  expect(failureOf([]).why).toBe("later");
});

test("what will never do is refused, with the server's reason", () => {
  expect(failureOf([error("invalid_argument", ["page"], "must be at least %{min}")])).toEqual({
    ok: false,
    why: "refused",
    message: "The page is not valid.",
    bookGone: false,
  });
  expect(failureOf([status(413)]).why).toBe("refused");
  expect(failureOf([error("invalid_attribute", ["bookId"])])).toMatchObject({ bookGone: true });
});

const x: Stroke = { tool: "pen", w: 0.002, pts: [0.1, 0.2] };

test("a save: its version, a conflict, no connection", async () => {
  answer({ success: true, data: { version: "v1" } });
  expect(await notesServer.save("b", 1, [x], "none")).toEqual({ ok: true, version: "v1" });
  answer({ success: false, errors: [error("conflict")] });
  expect(await notesServer.save("b", 1, [x], "none")).toEqual({ ok: false, why: "conflict" });
  answer({}, 401);
  expect(await notesServer.save("b", 1, [x], "none")).toEqual({ ok: false, why: "signed-out" });
  globalThis.fetch = (() => Promise.reject(new TypeError("offline"))) as unknown as typeof fetch;
  expect(await notesServer.save("b", 1, [x], "none")).toEqual({ ok: false, why: "later" });
});

test("a save that takes too long does not hold up the others, a lost connection does", async () => {
  const fail = (error: Error) => {
    globalThis.fetch = (() => Promise.reject(error)) as unknown as typeof fetch;
  };
  const late = { ok: false, why: "later", odd: true } as const;
  fail(new DOMException("too long", "TimeoutError"));
  expect(await notesServer.save("b", 1, [x], "none")).toEqual(late);
  expect(await bookmarksServer.put("b", 1, null)).toEqual(late);
  fail(new TypeError("offline"));
  expect(await bookmarksServer.put("b", 1, null)).toEqual({ ok: false, why: "later" });
});

test("a browser's storage that throws, or never answers, is an error and not a wait without end", async () => {
  const { indexedDB } = globalThis;
  const asOpen = (open: () => unknown) => Object.assign(globalThis, { indexedDB: { open } });
  const why = (work: Promise<unknown>) => work.then(() => "", String);
  try {
    asOpen(() => {
      throw new Error("forbidden");
    });
    expect(await why(openStores(20).marks.keys())).toContain("forbidden");
    asOpen(() => ({}));
    const stores = openStores(20);
    expect(await why(stores.marks.keys())).toContain("does not answer");
    expect(await why(stores.bookmarks.all())).toContain("does not answer");
  } finally {
    Object.assign(globalThis, { indexedDB });
  }
});

test("the notes of a backup go in parts that the server takes", () => {
  const heavy = { ...x, t: "a".repeat(9_000) };
  const marks = Array.from({ length: 500 }, (_, i) => ({ page: i + 1, strokes: [heavy, heavy] }));
  const bookmarks = Array.from({ length: 450 }, (_, i) => ({ page: i + 1, name: null }));
  const parts = importParts(marks, bookmarks);
  expect(parts.flatMap((p) => p.marks)).toEqual(marks);
  expect(parts.flatMap((p) => p.bookmarks)).toEqual(bookmarks);
  for (const part of parts) {
    expect(JSON.stringify(part).length).toBeLessThan(5 * 2 ** 20);
    expect(part.marks.length).toBeLessThanOrEqual(400);
    expect(part.bookmarks.length).toBeLessThanOrEqual(400);
  }
  expect(importParts([], [])).toEqual([]);
});

test("a page of a backup that is too large on its own is left out of the parts", () => {
  const pts = Array.from({ length: 1_000_000 }, () => 0.1234);
  expect(importParts([{ page: 1, strokes: [{ ...x, pts }] }], [])).toEqual([]);
});

test("strokes of a backup with numbers that are none are left out", () => {
  const broken = { ...x, pts: [0.1, Number.NaN] };
  const parts = importParts(
    [
      { page: 1, strokes: [broken, x] },
      { page: 2, strokes: [broken] },
    ],
    [],
  );
  expect(parts).toEqual([{ marks: [{ page: 1, strokes: [x] }], bookmarks: [] }]);
});

test("a broken stroke leaves the other strokes and bookmarks in the import", () => {
  const marks = marksFromBackup([[1, [x, null, x]]], 1);
  const bookmarks = [{ page: 1, name: "Here" }];
  const pages = [...marks].map(([page, strokes]) => ({ page, strokes }));
  expect(importParts(pages, bookmarks)).toEqual([
    { marks: [{ page: 1, strokes: [x, x] }], bookmarks },
  ]);
});

test("only readable marks go along when a backup's text has been set again", () => {
  const pages = [
    null,
    [1, [null, x]],
    [2, null],
    [3, [null]],
    ["four", [x]],
    [5, [{ ...x, pts: [0.1, 0.2, null, 0.4] }]],
    [6, [x]],
  ];
  expect([...marksFromBackup(pages, 5)]).toEqual([
    [1, [x]],
    [5, [x]],
  ]);
  expect(marksFromBackup({}, 5).size).toBe(0);
});
