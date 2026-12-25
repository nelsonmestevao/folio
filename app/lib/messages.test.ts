import { expect, test } from "bun:test";

// (test/folio_web/messages_test.exs writes them down, as the server gives them)
import given from "../../test/support/fixtures/messages.json";
import { sentenceOf, shorten } from "./messages";

type Given = Parameters<typeof sentenceOf>[0] & { from: string };

for (const { from, ...error } of given as Given[])
  test(`the server's answer to ${from} (${error.field ?? error.fields?.[0]}) is a sentence`, () => {
    const said = sentenceOf(error);
    expect(said).toMatch(/^[A-Z].*\.$/);
    expect(said).not.toMatch(
      /%\{|~r|undefined|\bmeta\b|^(Is|Are|Must|Has|Have|Length|Attribute)\b/,
    );
  });

test("a sentence says what is wrong, and with what", () => {
  const length = "length must be less than or equal to %{max}";
  expect(sentenceOf({ message: length, vars: { max: 1000 }, fields: ["title"] })).toBe(
    "The title can have at most 1000 letters.",
  );
  expect(sentenceOf({ message: "is not a PDF", field: "pdf" })).toBe("The file is not a PDF.");
  expect(sentenceOf({ message: "is wrong in %{some} way", field: "look.cloth" })).toBe(
    "The look is not valid.",
  );
  expect(sentenceOf({ message: "is odd", field: "nope" })).toBe("Something in it is odd.");
  expect(sentenceOf({ message: "The upload is too large.", field: null })).toBe(
    "The upload is too large.",
  );
});

test("a long title leaves room for the rest of a message", () => {
  expect(shorten("The Tide Tables")).toBe("The Tide Tables");
  const short = shorten(`${"Tides and ".repeat(30)}`);
  expect(short.length).toBeLessThanOrEqual(60);
  expect(short).toEndWith("…");
});
