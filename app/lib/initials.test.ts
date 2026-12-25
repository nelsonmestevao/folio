import { expect, test } from "bun:test";

import { initialsOf } from "./initials";

test("the first letters of the first and the last name", () => {
  expect(initialsOf("Inês Duarte")).toBe("ID");
  expect(initialsOf("  ana maria de sousa ")).toBe("AS");
  expect(initialsOf("Plato")).toBe("P");
  expect(initialsOf("élise@example.com")).toBe("É");
  // (letters that take two places in a string stay whole)
  expect(initialsOf("𝒜da 𝓛ovelace")).toBe("𝒜𝓛");
  expect(initialsOf("")).toBe("?");
});
