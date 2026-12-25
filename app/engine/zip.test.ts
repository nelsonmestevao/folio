import { expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";

import { unzip, zip } from "./zip.ts";

const bytes = async (b: Blob | undefined) => new Uint8Array(await b!.arrayBuffer());

test("what goes in comes out again", async () => {
  const data = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 31) & 255);
  const steps: number[] = [];
  const archive = await zip(
    [
      { name: "library.json", blob: new Blob(['{"a":1}']) },
      { name: "PDFs/Homère – Ἰλιάς.pdf", blob: new Blob([data]) },
      { name: "empty.txt", blob: new Blob([]) },
    ],
    (i) => void steps.push(i),
  );
  expect(archive.type).toBe("application/zip");
  expect(steps).toEqual([0, 1, 2]);

  const files = await unzip(archive);
  expect([...files.keys()]).toEqual(["library.json", "PDFs/Homère – Ἰλιάς.pdf", "empty.txt"]);
  expect(await files.get("library.json")!.text()).toBe('{"a":1}');
  expect(await bytes(files.get("PDFs/Homère – Ἰλιάς.pdf"))).toEqual(data);
  expect(files.get("empty.txt")!.size).toBe(0);
});

test("an archive of nothing is still an archive", async () => {
  const archive = await zip([]);
  expect(archive.size).toBe(22);
  expect((await unzip(archive)).size).toBe(0);
});

test("the header says when, how long, and the CRC of the words", async () => {
  const date = new Date(2024, 1, 29, 13, 45, 58);
  const archive = await zip([{ name: "a", blob: new Blob(["123456789"]), date }]);
  const v = new DataView(await archive.arrayBuffer());
  expect(v.getUint32(0, true)).toBe(0x04034b50);
  expect(v.getUint16(10, true)).toBe((13 << 11) | (45 << 5) | 29);
  expect(v.getUint16(12, true)).toBe((44 << 9) | (2 << 5) | 29);
  // The check value of CRC-32
  expect(v.getUint32(14, true)).toBe(0xcbf43926);
  expect(v.getUint32(22, true)).toBe(9);
});

test("files squeezed by another program are read too", async () => {
  const text = "again and ".repeat(200);
  const archive = await zip([{ name: "a.txt", blob: new Blob([deflateRawSync(text)]) }]);
  const raw = await bytes(archive);
  const v = new DataView(raw.buffer);
  // Say in the directory that the file is deflated.
  const dir = v.getUint32(raw.length - 6, true);
  v.setUint16(dir + 10, 8, true);
  const files = await unzip(new Blob([raw]));
  expect(await files.get("a.txt")!.text()).toBe(text);
});

test("something else is not an archive", async () => {
  await expect(
    unzip(new Blob(["just some words, more than there are in an end record"])),
  ).rejects.toThrow("not a ZIP file");
});
