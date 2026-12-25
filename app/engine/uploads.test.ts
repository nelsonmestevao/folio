import { afterAll, beforeAll, expect, spyOn, test } from "bun:test";

import { UploadError } from "../lib/upload.ts";
import type { TextChoice } from "./types.ts";
import { countOf, Uploads } from "./uploads.ts";

// (what fails is logged too)
const log = spyOn(console, "error");
beforeAll(() => void log.mockImplementation(() => {}));
afterAll(() => log.mockRestore());

const file = (name: string, type = "") => new File(["x"], name, { type });

/** Sending, as the test says it goes: by a file's name. */
function world() {
  const answers = new Map<string, Error | "known" | (() => Promise<void>)>();
  const sent: [name: string, choice: TextChoice, shelf: string | null][] = [];
  const shelfIds: (string | null)[] = [];
  let told = 0;
  const uploads = new Uploads({
    async send({ file: { name }, shelf, shelfId }, choice, step) {
      shelfIds.push(shelfId);
      sent.push([name, choice, shelf]);
      step(0.5);
      const answer = answers.get(name);
      if (answer instanceof Error) throw answer;
      if (typeof answer === "function") await answer();
      return { known: answer === "known" };
    },
    turn: async (work) => {
      await null;
      return work();
    },
    tell: () => told++,
  });
  const stages = () => uploads.items.map(({ name, stage }) => `${name} ${stage}`);
  return { uploads, answers, sent, shelfIds, stages, told: () => told };
}

test("nothing goes out before it is asked for", async () => {
  const { uploads, sent, stages } = world();
  uploads.add([{ file: file("a.pdf") }, { file: file("b.txt"), shelf: "Sea", section: "North" }]);
  expect(sent).toEqual([]);
  expect(stages()).toEqual(["a.pdf chosen", "b.txt chosen"]);
  expect(uploads.items.map((i) => i.text)).toEqual([false, true]);
  expect(uploads.items[1]).toMatchObject({ shelf: "Sea", section: "North" });

  await uploads.run({ style: "essay" });
  expect(sent).toEqual([
    ["a.pdf", { style: "essay" }, null],
    ["b.txt", { style: "essay" }, "Sea"],
  ]);
  expect(stages()).toEqual(["a.pdf added", "b.txt added"]);
});

test("each file says how it went, and why not", async () => {
  const { uploads, answers, stages } = world();
  answers.set("b.pdf", "known");
  answers.set("c.pdf", new UploadError("The PDF is too large: it can have 200 MB.", 413));
  answers.set("d.pdf", new Error("Invalid PDF structure."));
  uploads.add(["a", "b", "c", "d", "e"].map((n) => ({ file: file(`${n}.pdf`) })));
  await uploads.run({});
  expect(stages()).toEqual([
    "a.pdf added",
    "b.pdf known",
    "c.pdf failed",
    "d.pdf failed",
    "e.pdf added",
  ]);
  expect(uploads.items[2]!.why).toBe("The PDF is too large: it can have 200 MB.");
  expect(uploads.items[3]!.why).toBe("Folio can’t read this file.");
  expect(countOf(uploads.items)).toEqual({ added: 2, known: 1, failed: 2, unfit: 0 });
});

test("without the server the others are not tried, and can all be tried again", async () => {
  const { uploads, answers, sent, stages } = world();
  answers.set("a.pdf", new UploadError("The server could not be reached.", 0));
  uploads.add([{ file: file("a.pdf") }, { file: file("b.txt") }]);
  await uploads.run({ style: "study" });
  expect(sent).toHaveLength(1);
  expect(stages()).toEqual(["a.pdf failed", "b.txt failed"]);
  expect(uploads.items[1]!.why).toBe("Not sent: the server could not be reached.");

  answers.clear();
  await uploads.retry();
  expect(stages()).toEqual(["a.pdf added", "b.txt added"]);
  // (set as it was chosen)
  expect(sent.at(-1)).toEqual(["b.txt", { style: "study" }, null]);
});

test("an ended session stops them too, and whoever asked hears of it", async () => {
  const { uploads, answers, stages } = world();
  answers.set("a.pdf", new UploadError("Sign in to add books.", 401));
  uploads.add([{ file: file("a.pdf") }, { file: file("b.pdf") }]);
  await uploads.run({});
  expect(uploads.signedOut).toBe(true);
  expect(stages()).toEqual(["a.pdf failed", "b.pdf failed"]);
});

test("a file that is no book is said to be none at once, and is never sent", async () => {
  const { uploads, sent, stages } = world();
  uploads.add([{ file: file("a.docx") }, { file: file("b.pdf") }]);
  expect(stages()).toEqual(["a.docx unfit", "b.pdf chosen"]);
  await uploads.run({});
  await uploads.retry();
  expect(sent.map(([name]) => name)).toEqual(["b.pdf"]);
});

test("what is chosen while others go out waits until it is asked for", async () => {
  const { uploads, answers, stages } = world();
  answers.set("a.pdf", async () => uploads.add([{ file: file("late.pdf") }]));
  uploads.add([{ file: file("a.pdf") }]);
  await uploads.run({});
  expect(stages()).toEqual(["a.pdf added", "late.pdf chosen"]);
});

test("asked for while others go out, it goes after them, one at a time", async () => {
  const { uploads, answers, sent, stages } = world();
  answers.set("a.pdf", async () => {
    uploads.add([{ file: file("late.pdf") }]);
    void uploads.run({});
    expect(sent).toHaveLength(1);
  });
  uploads.add([{ file: file("a.pdf") }]);
  await uploads.run({});
  expect(stages()).toEqual(["a.pdf added", "late.pdf added"]);
});

test("a chosen file can be left out; what is done goes with the next choice", async () => {
  const { uploads, stages } = world();
  uploads.add([{ file: file("a.pdf") }, { file: file("b.pdf") }]);
  uploads.drop(uploads.items[0]!.id);
  expect(stages()).toEqual(["b.pdf chosen"]);
  await uploads.run({});
  uploads.drop(uploads.items[0]!.id);
  expect(stages()).toEqual(["b.pdf added"]);
  uploads.sweep("added", "known");
  expect(stages()).toEqual([]);
});

const sea = { id: "s1", name: "Sea" };
const land = { id: "s2", name: "Land" };

test("loose files go to the shelf that is picked, and so do those chosen later", async () => {
  const { uploads, sent, shelfIds } = world();
  uploads.add([
    { file: file("a.pdf"), place: sea },
    { file: file("b.pdf"), shelf: "Folder", section: "North" },
  ]);
  expect(uploads.place).toEqual(sea);
  uploads.putAt(land);
  uploads.add([{ file: file("c.pdf"), place: sea }]);
  expect(uploads.items.map((x) => [x.shelf, x.section, x.loose])).toEqual([
    ["Land", null, true],
    ["Folder", "North", false],
    ["Land", null, true],
  ]);
  await uploads.run({});
  expect(sent.map(([, , shelf]) => shelf)).toEqual(["Land", "Folder", "Land"]);
  expect(shelfIds).toEqual(["s2", null, "s2"]);
});

test("no shelf stays picked for the files chosen later", () => {
  const { uploads } = world();
  uploads.add([{ file: file("a.pdf"), place: sea }]);
  uploads.putAt(null);
  uploads.add([{ file: file("b.pdf"), place: sea }]);
  expect(uploads.items.map((x) => x.shelf)).toEqual([null, null]);
});

test("another shelf changes nothing for files on their way, or tried again", async () => {
  const { uploads, answers, shelfIds } = world();
  answers.set("a.pdf", new Error("Broken"));
  answers.set("b.pdf", async () => uploads.putAt(land));
  uploads.add(["a", "b", "c"].map((n) => ({ file: file(`${n}.pdf`), place: sea })));
  await uploads.run({});
  await uploads.retry();
  expect(shelfIds).toEqual(["s1", "s1", "s1", "s1"]);
  expect(uploads.items.map((x) => x.shelf)).toEqual(["Sea", "Sea", "Sea"]);
});
