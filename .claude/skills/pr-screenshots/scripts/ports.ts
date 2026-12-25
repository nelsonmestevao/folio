// What a run claims while it's up: the ports its servers listen on, and the worktree
// kept for its project's before side. Each project and branch hashes to a block of
// ports, so a branch keeps its URLs from one run to the next. A run claims its block
// in /tmp/pr-screenshots/.ports the moment it picks it, minutes before its servers
// listen, so a run started meanwhile moves on to the next block instead of taking it.
// This module has no versioned imports, so `bun test` can load it.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Exit, type Ports, ROOT_DIR } from "./common.ts";

// Away from the 3000s, 4000s and 8000s that dev servers pick by hand, and below the
// ports the system hands out for outgoing connections (from 32768 on Linux, 49152 on
// macOS).
export const PORT_RANGE = { from: 20000, to: 30000 };
const BLOCK = 10;
const USED = 5;

export const CLAIMS_DIR = join(ROOT_DIR, ".ports");

/** A block's ports: the after server on its first, ending in 0, and the before on the next. */
export type Block = { after: Ports; before: Ports; setup: number };

const block = (base: number): Block => ({
  after: { http: base, debugger: base + 2 },
  before: { http: base + 1, debugger: base + 3 },
  setup: base + 4,
});

/** The first port of the block a run's folder (its project and branch) hashes to. */
export function firstBlock(owner: string): number {
  const blocks = (PORT_RANGE.to - PORT_RANGE.from) / BLOCK;
  return PORT_RANGE.from + Number(BigInt(Bun.hash(owner)) % BigInt(blocks)) * BLOCK;
}

/**
 * Claims key, a port or a name, for owner, a run's folder. A claim holds while its run's
 * .stage folder exists: one whose run is gone, or the owner's own from an earlier run,
 * is taken over.
 */
export function claim(key: number | string, owner: string, claims = CLAIMS_DIR): boolean {
  mkdirSync(claims, { recursive: true });
  const file = join(claims, String(key));
  for (let tries = 0; tries < 2; tries++) {
    try {
      writeFileSync(file, owner, { flag: "wx" });
      return true;
    } catch {
      const holder = readOwner(file);
      if (holder && holder !== owner && existsSync(join(holder, ".stage"))) return false;
      rmSync(file, { force: true });
    }
  }
  return false;
}

const readOwner = (file: string) => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
};

/**
 * The owner's block: the one it hashes to, else the next one with no port in use or
 * claimed by another run. Its .stage folder must exist first, so its claims hold.
 */
export async function claimBlock(
  owner: string,
  inUse: (port: number) => Promise<boolean>,
  claims = CLAIMS_DIR,
  first = firstBlock(owner),
): Promise<Block> {
  mkdirSync(claims, { recursive: true });
  const size = PORT_RANGE.to - PORT_RANGE.from;
  for (let offset = 0; offset < size; offset += BLOCK) {
    const base = PORT_RANGE.from + ((first - PORT_RANGE.from + offset) % size);
    const claimed: number[] = [];
    for (let port = base; port < base + USED; port++) {
      if ((await inUse(port)) || !claim(port, owner, claims)) break;
      claimed.push(port);
    }
    if (claimed.length === USED) return block(base);
    for (const port of claimed) rmSync(join(claims, String(port)), { force: true });
  }
  throw new Exit(`No free block of ports between ${PORT_RANGE.from} and ${PORT_RANGE.to}.`);
}

/** Lets go of every port the owner claimed. */
export function release(owner: string, claims = CLAIMS_DIR) {
  if (!existsSync(claims)) return;
  for (const name of readdirSync(claims)) {
    if (readOwner(join(claims, name)) === owner) rmSync(join(claims, name), { force: true });
  }
}
