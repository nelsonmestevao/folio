// What every pr-screenshots command shares: where a run keeps its files, the two sides
// and their servers, git, JSON files and messages.
//
// A script imports each package with its version, such as "pngjs@7.0.0". Bun installs
// it in its own cache on first use, so there is no package.json or node_modules. The
// one exception is playwright-core: page.ts imports it at the version the project's
// flake.nix sets in PLAYWRIGHT_VERSION.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { BrowserContextOptions, Page } from "playwright-core";
import type { Plan, Rule } from "./plan.ts";

export const SCRIPTS_DIR = import.meta.dir;
export const ROOT_DIR = "/tmp/pr-screenshots";

export type Side = "after" | "before";
export const SIDES: Side[] = ["after", "before"];

/** Stops the command with a message and an exit code. main.ts prints it. */
export class Exit extends Error {
  constructor(
    message: string,
    readonly code = 1,
  ) {
    super(message);
  }
}

const COLORS = { blue: 34, green: 32, yellow: 33, red: 31 };

/** Prints a message, in color only on a terminal: an agent reading the output gets plain text. */
export function say(color: keyof typeof COLORS, message: string) {
  console.log(process.stdout.isTTY ? `\x1b[${COLORS[color]}m${message}\x1b[0m` : message);
}

/** Runs a program and returns what it printed, trimmed. Stops with its error if it fails. */
export function exec(command: string[], cwd?: string): string {
  if (!Bun.which(command[0])) {
    throw new Exit(`${command[0]} isn't on the PATH: run this in the project's nix shell (direnv, or \`nix develop\`).`);
  }
  const result = Bun.spawnSync(command, { cwd, stderr: "pipe" });
  if (!result.success) throw new Exit(`${command.join(" ")} failed: ${result.stderr.toString().trim()}`);
  return result.stdout.toString().trim();
}

export const git = (args: string[], cwd?: string) => exec(["git", ...args], cwd);

/** The checkout a worktree belongs to, or the checkout itself. */
export const mainCheckout = (path: string) =>
  dirname(git(["rev-parse", "--path-format=absolute", "--git-common-dir"], path));

/** This run: the checkout, its project's name and the folder that keeps the run's files. */
export type Run = { checkout: string; project: string; out: string };

export function currentRun(): Run {
  const checkout = git(["rev-parse", "--show-toplevel"]);
  const project = basename(mainCheckout(checkout));
  const branch = git(["rev-parse", "--abbrev-ref", "HEAD"], checkout);
  const name = branch === "HEAD" ? git(["rev-parse", "--short", "HEAD"], checkout) : branch;
  return { checkout, project, out: join(ROOT_DIR, project, name) };
}

export function readJson<T>(path: string): T | undefined {
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
}

export function writeJson(path: string, data: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
}

/** The ports a side's server and its LiveDebugger listen on, which stage up picks. */
export type Ports = { http: number; debugger: number };

/**
 * What stage up keeps in .stage/state.json, from its start: the before side's commit
 * and worktree, the ports, the servers once they run, and the pid of the stage up
 * still starting them.
 */
export type State = {
  base: string;
  base_sha: string;
  before_dir: string;
  ports: Record<Side, Ports>;
  setup_debugger: number;
  pids: Partial<Record<Side, number>>;
  up_pid?: number;
};

export const statePath = (out: string) => join(out, ".stage", "state.json");

export const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** The run's state, for the commands that need its servers up. */
export function servers(out: string): State & { pids: Record<Side, number> } {
  const state = readJson<State>(statePath(out));
  if (state && !state.before_dir) {
    throw new Exit("An older version of the scripts started this run: run `stage down`, then `stage up`.");
  }
  if (state?.up_pid && alive(state.up_pid)) {
    throw new Exit(`stage up is still starting the servers (pid ${state.up_pid}): wait for it to finish.`);
  }
  if (!state?.pids.after || !state.pids.before) throw new Exit("The servers are not up: run `pr-screenshots stage up` first.");
  return state as State & { pids: Record<Side, number> };
}

export const baseUrl = (state: State, side: Side) => `http://127.0.0.1:${state.ports[side].http}`;

/** What shoot and record took, in manifest.json, for publish to put in the PR. */
export type Pair = { view: string; before: string | null; after: string; status: "new" | "changed" | "unchanged" };
export type Manifest = {
  shots?: { n: number; id: string; title: string; caption?: string | null; path?: string; pairs: Pair[] }[];
  video?: {
    file: string;
    title: string;
    caption?: string | null;
    seconds?: number;
    bytes?: number;
    chapters?: { at: number; caption: string }[];
  };
};

/**
 * What a project's scripts/app.ts tells the other scripts. app.ts is the only script
 * that differs from one project to the next.
 */
export type App = {
  /** The mix tasks that build a side after `mix deps.get`, run as one `mix do` (default: compile). */
  build?: string[];
  /** The mix commands that fill the template database, each a list of arguments. */
  template: (run: Run) => string[][];
  /** Variables config/runtime.exs must read besides DB_NAME, so a server never uses the dev data. */
  reads?: string[];
  /**
   * Gets the template build, or a side's server, ready to start, and returns the
   * variables it needs. It runs again on each reset.
   */
  prepare?: (run: Run, target: Side | "template") => Record<string, string>;
  /** Options for every browser context, such as the HTTP credentials a page may ask for. */
  context?: BrowserContextOptions;
  /** The keys plan.json may have besides the shared ones, and what each takes. */
  planKeys?: Record<string, Rule>;
  /** Signs a new page in on the server at url. Without it, pages open signed out. */
  signIn?: (page: Page, url: string, plan: Plan) => Promise<void>;
};
