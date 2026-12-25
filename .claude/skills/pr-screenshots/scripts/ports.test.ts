import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { claim, claimBlock, firstBlock, PORT_RANGE, release } from "./ports.ts";

const free = async () => false;
let root: string;
let claims: string;

/** A run's folder, with its .stage folder while it's up. */
function run(name: string, up = true) {
  const out = join(root, name);
  if (up) mkdirSync(join(out, ".stage"), { recursive: true });
  return out;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "prshots-ports-"));
  claims = join(root, ".ports");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("firstBlock", () => {
  test("gives a branch the same block each time, inside the range, on a multiple of 10", () => {
    const first = firstBlock("/tmp/pr-screenshots/bookshop/main");
    expect(firstBlock("/tmp/pr-screenshots/bookshop/main")).toBe(first);
    expect(first).toBeGreaterThanOrEqual(PORT_RANGE.from);
    expect(first).toBeLessThan(PORT_RANGE.to);
    expect(first % 10).toBe(0);
  });
});

describe("claimBlock", () => {
  test("puts after on the block's first port and before on the next", async () => {
    expect(await claimBlock(run("a"), free, claims, 25000)).toEqual({
      after: { http: 25000, debugger: 25002 },
      before: { http: 25001, debugger: 25003 },
      setup: 25004,
    });
  });

  test("moves to the next block when a port is in use", async () => {
    const block = await claimBlock(run("a"), async (port) => port === 25003, claims, 25000);
    expect(block.after.http).toBe(25010);
    expect(readdirSync(claims).sort()).toEqual(["25010", "25011", "25012", "25013", "25014"]);
  });

  test("moves to the next block when another run that is up claimed it", async () => {
    await claimBlock(run("a"), free, claims, 25000);
    expect((await claimBlock(run("b"), free, claims, 25000)).after.http).toBe(25010);
  });

  test("takes over the claims of a run that is gone, and its own from before", async () => {
    const gone = run("gone");
    await claimBlock(gone, free, claims, 25000);
    rmSync(join(gone, ".stage"), { recursive: true });
    const b = run("b");
    expect((await claimBlock(b, free, claims, 25000)).after.http).toBe(25000);
    expect((await claimBlock(b, free, claims, 25000)).after.http).toBe(25000);
  });

  test("goes round to the start of the range", async () => {
    expect((await claimBlock(run("a"), async (port) => port >= 29990, claims, 29990)).after.http).toBe(20000);
  });
});

describe("claim", () => {
  test("holds a name for one run that is up, and lets the next take it once released", () => {
    const [a, b] = [run("a"), run("b")];
    expect(claim("bookshop.base", a, claims)).toBe(true);
    expect(claim("bookshop.base", b, claims)).toBe(false);
    expect(claim("bookshop.base", a, claims)).toBe(true);
    release(a, claims);
    expect(claim("bookshop.base", b, claims)).toBe(true);
  });
});

describe("release", () => {
  test("lets go of the owner's claims only", async () => {
    const a = run("a");
    await claimBlock(a, free, claims, 25000);
    await claimBlock(run("b"), free, claims, 25000);
    release(a, claims);
    expect(readdirSync(claims).sort()).toEqual(["25010", "25011", "25012", "25013", "25014"]);
    expect(existsSync(join(claims, "25000"))).toBe(false);
  });
});
