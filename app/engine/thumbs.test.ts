import { expect, test } from "bun:test";

import { Thumbs } from "./thumbs.ts";

/** An open book whose small pictures are still being read from the store; `arrive` says they are there. */
function open() {
  const visit = {};
  let arrive = () => {};
  const parts = {
    visit,
    thumbVisit: visit,
    meta: { id: "a-book" },
    doc: null,
    thumbs: new Map([[1, "blob:page-1"]]),
    thumbsKept: new Promise<void>((done) => (arrive = done)),
  };
  // (only what `thumb` needs of the reader)
  const reader = Object.assign(Object.create(Thumbs.prototype), parts) as Thumbs;
  return { reader, arrive };
}

test("a page's small picture is given once the kept ones are read", async () => {
  const { reader, arrive } = open();
  const asked = reader.thumb(1);
  arrive();
  expect(await asked).toBe("blob:page-1");
});

test("a book closed while its pictures are read gives none", async () => {
  const { reader, arrive } = open();
  const asked = reader.thumb(1);
  reader.visit = null;
  reader.dropThumbs();
  arrive();
  expect(await asked).toBeNull();
});

test("a picture asked for in one book is never one of the next book's", async () => {
  const { reader, arrive } = open();
  const asked = reader.thumb(1);
  reader.visit = reader.thumbVisit = {};
  reader.thumbs = new Map([[1, "blob:another-book"]]);
  arrive();
  expect(await asked).toBeNull();
});
