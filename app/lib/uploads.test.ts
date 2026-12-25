import { expect, test } from "bun:test";

import type { UploadItem, UploadStage } from "@/engine/events.ts";

import { sizeOf, summaryOf } from "./uploads";

const items = (...stages: UploadStage[]) =>
  stages.map((stage, id) => ({ id, stage }) as UploadItem);

test("it says what was added, what was here and what failed", () => {
  expect(summaryOf(items("added", "added", "known", "failed"))).toBe(
    "2 added, 1 already here, 1 not added",
  );
  expect(summaryOf(items("known"))).toBe("1 already here");
  expect(summaryOf(items("unfit", "chosen"))).toBe("1 is not a book");
  expect(summaryOf(items("unfit", "unfit"))).toBe("2 are not books");
});

test("while some are on their way it says how many are done", () => {
  expect(summaryOf(items("added", "going", "waiting"))).toBe("Adding: 1 of 3 done");
  expect(summaryOf(items("chosen", "going"))).toBe("Adding: 0 of 1 done");
});

test("before anything is sent it says nothing", () => {
  expect(summaryOf(items("chosen", "chosen"))).toBe("");
});

test("sizes are in words that people know", () => {
  expect([500, 12_300, 4_200_000, 31_000_000].map(sizeOf)).toEqual([
    "1 KB",
    "12 KB",
    "4.2 MB",
    "31 MB",
  ]);
});
