import { afterEach, expect, test } from "bun:test";

import { deleteBookmark, importNotes, putMark } from "./rpc";
import type { Stroke } from "./strokes";

const input = { bookId: "b", page: 1 };
const fields: ["version"] = ["version"];
const strokes: Stroke[] = [{ tool: "pen", w: 0.002, pts: [0.1, 0.2] }];
const real = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = real;
});

/** Stands in for the server, and notes what it is asked. */
function server() {
  const calls: { url: string; init: RequestInit }[] = [];
  const answer = async (url: RequestInfo | URL, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return Response.json({ success: true, data: {} });
  };
  return { calls, answer };
}

test("calls with strokes in them go to the route that takes large ones", async () => {
  const { calls, answer } = server();
  globalThis.fetch = answer as typeof fetch;

  const save = { ...input, strokes, baseVersion: "none" };
  await putMark({ input: save, fields, headers: { "X-CSRF-Token": "t" } });
  await importNotes({ input: { bookId: "b", marks: [{ page: 1, strokes }] } });
  await deleteBookmark({ input });

  expect(calls.map((call) => call.url)).toEqual(["/rpc/notes", "/rpc/notes", "/rpc/run"]);
  expect(calls[0]?.init.headers).toMatchObject({ "X-CSRF-Token": "t" });
  expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
    action: "put_mark",
    input: save,
    fields,
  });
});

test("a fetch of the caller's own is kept", async () => {
  const { calls, answer } = server();
  await putMark({
    input: { ...input, strokes, baseVersion: "none" },
    fields,
    customFetch: answer,
  });

  expect(calls.map((call) => call.url)).toEqual(["/rpc/notes"]);
});
