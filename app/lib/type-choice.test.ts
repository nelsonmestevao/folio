import { expect, test } from "bun:test";

import { restyled, sampleChoice, tidy } from "./type-choice";

test("what is as it came is left out", () => {
  expect(tidy({ style: "novel", size: 2, lead: 1, wide: 1, easy: false, even: undefined })).toEqual(
    {
      style: "novel",
    },
  );
  expect(tidy({ style: "novel", size: 3, even: false })).toEqual({
    style: "novel",
    size: 3,
    even: false,
  });
});

test("another style comes with its own manners; how large you like it stays", () => {
  const choice = { style: "novel", type: "inter", size: 4, even: false, easy: true };
  expect(restyled(choice, "essay")).toEqual({ style: "essay", size: 4 });
  // (each text gets the one that suits it)
  expect(restyled(choice, undefined)).toEqual({ size: 4 });
});

test("the chosen style is shown with all that was changed, the others as they come", () => {
  const choice = { style: "novel", type: "inter", size: 4 };
  expect(sampleChoice(choice, "novel")).toEqual(choice);
  expect(sampleChoice(choice, "essay")).toEqual({ style: "essay", size: 4 });
});
