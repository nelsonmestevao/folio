import { expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { Library } from "@/components/library";

test("the page has a heading", () => {
  expect(renderToStaticMarkup(<Library />)).toContain(">Folio</h1>");
});
