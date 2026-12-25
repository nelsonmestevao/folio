// Starts and stops the two dev servers the screenshots are taken from: this checkout
// (after), and its merge base (before), on the ports of this project and branch.

import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { SQL, type Subprocess } from "bun";
import { app } from "./app.ts";
import {
  alive,
  baseUrl,
  currentRun,
  Exit,
  exec,
  git,
  mainCheckout,
  type Ports,
  ROOT_DIR,
  readJson,
  type Run,
  type Side,
  SIDES,
  type State,
  say,
  servers,
  statePath,
  writeJson,
} from "./common.ts";
import { claim, claimBlock, release } from "./ports.ts";

export const usage = `Usage:
  pr-screenshots stage up [--base=<ref>]
  pr-screenshots stage down
  pr-screenshots stage reset [--template] [<side>...]
  pr-screenshots stage status

Commands:
  up       Check out the merge base in the worktree kept for this project's before
           side (a throwaway one while another run has it), build the template
           database (this branch's migrations, the app's data and the run's
           setup.exs), clone it for each side and start both servers, on the
           ports this project and branch hash to (ports.ts).
  down     Stop the servers, drop the databases and let go of the ports. The kept
           worktree stays, with its build, so the next up compiles only what changed.
  reset    Clone the template again for each side (before, after; both when none
           is named), dropping what the steps changed, and restart its server on
           the same ports.
  status   Show the servers of this run.

Options:
  --base=<ref>   Branch (or commit) to compare with. Defaults to the PR's base, else main.
  --template     With reset: build the template again first, as up does, such as
                 after a change to setup.exs. Nothing is compiled again.`;

// LiveDebugger starts with the app, on this port unless told another
const liveDebugger = (port: number) => ({ ELIXIR_ERL_OPTIONS: `-live_debugger port ${port}` });

// --- The two sides ------------------------------------------------------------

/** Where a side's code is: this checkout, or the worktree of the merge base. */
const sideDir = (run: Run, state: State, side: Side) => (side === "after" ? run.checkout : state.before_dir);

/**
 * The worktree kept for the project's before side between runs, so the next up compiles
 * only what changed between the two bases: Mix rebuilds everything in a new folder.
 */
const keptBase = (run: Run) =>
  join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "pr-screenshots", run.project, "base");

/** Checks out sha in dir, a worktree of the checkout, keeping its build if it has one. */
function checkoutBase(run: Run, dir: string, sha: string) {
  // A worktree whose folder is gone, such as one /tmp's cleanup took, blocks adding it again
  git(["worktree", "prune"], run.checkout);
  const known = git(["worktree", "list", "--porcelain"], run.checkout).split("\n").includes(`worktree ${dir}`);
  if (known) {
    git(["checkout", "--quiet", "--force", "--detach", sha], dir);
    git(["clean", "--quiet", "-fdx", "-e", "/deps", "-e", "/_build", "-e", "node_modules"], dir);
  } else {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dirname(dir), { recursive: true });
    git(["worktree", "add", "--detach", dir, sha], run.checkout);
  }
}

// Each run has its own databases, so two branches of a project can be up at once
const dbName = (run: Run, target: Side | "template") =>
  `${run.project}_prshots_${Bun.hash(run.out).toString(36).slice(0, 7)}_${target}`;

/** Without DB_NAME (and what app.ts adds), the server would use the dev data. */
function checkReadsEnv(side: Side, cwd: string) {
  const runtime = readFileSync(join(cwd, "config", "runtime.exs"), "utf8");
  for (const name of ["DB_NAME", ...(app.reads ?? [])]) {
    if (runtime.includes(name)) continue;
    throw new Exit(`The ${side} side's config/runtime.exs doesn't read ${name}: rebase on main.`);
  }
}

/** The PR's base branch, else main. */
function baseBranch(checkout: string): string {
  const found = Bun.spawnSync(["gh", "pr", "view", "--json", "baseRefName", "--jq", ".baseRefName"], {
    cwd: checkout,
    stderr: "ignore",
  });
  return (found.success && found.stdout.toString().trim()) || "main";
}

/** Where this branch left base: on origin when base is a branch there, else base as a commit. */
function mergeBase(checkout: string, base: string) {
  Bun.spawnSync(["git", "fetch", "--quiet", "origin", base], { cwd: checkout, stderr: "ignore" });
  // Fetching a commit succeeds too, but leaves no origin/<commit> branch
  const branch = `refs/remotes/origin/${base}`;
  const onOrigin = Bun.spawnSync(["git", "rev-parse", "--verify", "--quiet", branch], { cwd: checkout }).success;
  const ref = onOrigin ? `origin/${base}` : base;
  return { ref, sha: git(["merge-base", "HEAD", ref], checkout) };
}

// What a side needs besides its source: Elixir and JS dependencies, and the build
const BUILD_FOLDERS = ["deps", "_build", "assets/node_modules", "app/node_modules"];

/**
 * The build folders of another checkout that the target lacks, so a side fetches and
 * compiles less. _build goes entry by entry, so a checkout that only ran the tests still
 * gets the dev build, and never takes the test build.
 */
function copyBuild(source: string, target: string) {
  for (const folder of BUILD_FOLDERS) {
    if (!existsSync(join(source, folder)) || !existsSync(dirname(join(target, folder)))) continue;
    const entries =
      folder === "_build"
        ? readdirSync(join(source, folder)).filter((entry) => entry !== "test").map((entry) => join(folder, entry))
        : [folder];
    for (const entry of entries) {
      if (existsSync(join(target, entry))) continue;
      mkdirSync(dirname(join(target, entry)), { recursive: true });
      say("blue", `Copying ${entry} from ${source}`);
      exec(["cp", "-a", "--reflink=auto", join(source, entry), join(target, entry)]);
    }
  }
}

// --- Programs -------------------------------------------------------------------

const DB_KEYS = ["DB_USERNAME", "DB_PASSWORD", "DB_HOST", "DB_PORT"];

/**
 * The Postgres settings mix uses: .env, .env.dev and .env.dev.local of the main checkout,
 * then of this one, then the shell's. A worktree has none of those files, so both sides
 * and the database calls get these.
 */
function dbEnv(run: Run): Record<string, string> {
  const values: Record<string, string> = {};
  const folders = [...new Set([mainCheckout(run.checkout), run.checkout])];
  for (const file of folders.flatMap((folder) => [".env", ".env.dev", ".env.dev.local"].map((name) => join(folder, name)))) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split("\n")) {
      const match = line.trim().match(/^(?:export\s+)?(\w+)\s*=\s*(.*)$/);
      if (match && DB_KEYS.includes(match[1])) values[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, "$2");
    }
  }
  for (const key of DB_KEYS) if (process.env[key] !== undefined) values[key] = process.env[key]!;
  return values;
}

// The mix commands still running, so a failed `up` can stop the others
const running = new Set<number>();

/** Runs mix in the checkout's own nix shell, so each side gets its own toolchain. */
async function mix(run: Run, cwd: string, args: string[], log: string, env: Record<string, string>) {
  const output = openSync(log, "a");
  const child = Bun.spawn(["nix", "develop", "--quiet", "--command", "mix", ...args], {
    cwd,
    env: { ...process.env, ...dbEnv(run), ...env },
    stdio: ["ignore", output, output],
    detached: true,
  });
  running.add(child.pid);
  const code = await child.exited;
  running.delete(child.pid);
  closeSync(output);
  if (code !== 0) throw new Exit(`mix ${args.join(" ")} failed in ${cwd}\n${readFileSync(log, "utf8").slice(-3000)}`);
}

/**
 * Runs fn while holding a lock every run on this machine shares. A lock whose holder
 * is gone is taken over.
 */
async function withLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const lock = join(ROOT_DIR, ".locks", name);
  mkdirSync(dirname(lock), { recursive: true });
  for (const deadline = Date.now() + 10 * 60_000; ; await Bun.sleep(300)) {
    try {
      mkdirSync(lock);
      writeFileSync(join(lock, "pid"), String(process.pid));
      break;
    } catch {
      // No pid yet: its holder is between taking the lock and writing it, or died there
      let holder = 0;
      try {
        holder = Number(readFileSync(join(lock, "pid"), "utf8"));
      } catch {}
      const stale = holder ? !alive(holder) : Date.now() - (statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? 0) > 30_000;
      if (stale) rmSync(lock, { recursive: true, force: true });
      if (Date.now() > deadline) throw new Exit(`Waited 10 minutes for the ${name} lock, held by pid ${holder}.`);
    }
  }
  try {
    return await fn();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

/**
 * Fetches a side's dependencies, then builds it with app.ts's tasks. Two `mix deps.get`
 * at once, of two sides or two runs, both write Hex's cache (~/.hex/cache.ets), and one
 * of them crashes, so they take turns.
 */
async function build(run: Run, state: State, side: Side, env: Record<string, string>) {
  const log = join(run.out, "logs", `${side}-setup.log`);
  await withLock("hex", () => mix(run, sideDir(run, state, side), ["deps.get"], log, env));
  const tasks = app.build ?? ["compile"];
  await mix(run, sideDir(run, state, side), ["do", ...tasks.flatMap((task, i) => (i ? ["+", task] : [task]))], log, env);
}

/** Fills the template database with this branch's code: the app's commands, then setup.exs. */
async function buildTemplate(run: Run, env: Record<string, string>) {
  const template = dbName(run, "template");
  await dropDb(run, "template");
  const commands = app.template(run);
  const setupExs = join(run.out, "setup.exs");
  if (existsSync(setupExs)) commands.push(["run", setupExs]);
  for (const args of commands) {
    say("blue", `Building ${template}: mix ${args.join(" ")}`);
    await mix(run, run.checkout, args, join(run.out, "logs", "template.log"), {
      ...env,
      ...app.prepare?.(run, "template"),
      DB_NAME: template,
    });
  }
}

/** Runs one statement on the dev Postgres, the one config/runtime.exs connects to. */
async function postgres(run: Run, statement: string) {
  const db = dbEnv(run);
  const sql = new SQL({
    hostname: db.DB_HOST ?? "localhost",
    port: Number(db.DB_PORT ?? 5432),
    username: db.DB_USERNAME ?? "postgres",
    password: db.DB_PASSWORD ?? "postgres",
    database: "postgres",
  });
  try {
    await sql.unsafe(statement);
  } finally {
    await sql.close();
  }
}

const dropDb = (run: Run, target: Side | "template") =>
  postgres(run, `DROP DATABASE IF EXISTS "${dbName(run, target)}" WITH (FORCE)`);

async function cloneDb(run: Run, side: Side) {
  await dropDb(run, side);
  await postgres(run, `CREATE DATABASE "${dbName(run, side)}" TEMPLATE "${dbName(run, "template")}"`);
}

// --- Ports ----------------------------------------------------------------------

async function portTaken(port: number): Promise<boolean> {
  try {
    (await Bun.connect({ hostname: "127.0.0.1", port, socket: { data() {} } })).end();
    return true;
  } catch {
    return false;
  }
}

// --- Servers --------------------------------------------------------------------

/**
 * Starts the side's server on a fresh copy of the data. It runs in a process group of
 * its own, so stop() ends it with everything it started, and it outlives this command.
 */
async function startServer(run: Run, state: State, side: Side): Promise<Subprocess> {
  await cloneDb(run, side);
  const ports = state.ports[side];
  const log = openSync(join(run.out, "logs", `${side}-server.log`), "a");
  const server = Bun.spawn(["nix", "develop", "--quiet", "--command", "mix", "phx.server"], {
    cwd: sideDir(run, state, side),
    env: {
      ...process.env,
      ...dbEnv(run),
      ...app.prepare?.(run, side),
      ...liveDebugger(ports.debugger),
      PORT: String(ports.http),
      DB_NAME: dbName(run, side),
      MIX_ENV: "dev",
    },
    stdio: ["ignore", log, log],
    detached: true,
  });
  server.unref();
  closeSync(log);
  return server;
}

/**
 * Waits until the server is ready, and stops with its log if it dies first. Both sides
 * are compiled by then: what's left is the start and the asset watchers' first build.
 */
async function waitForServer(run: Run, side: Side, server: Subprocess, url: string) {
  const log = join(run.out, "logs", `${side}-server.log`);
  const deadline = Date.now() + 5 * 60_000;
  let missing = "";
  while (Date.now() < deadline) {
    if (server.exitCode !== null) throw new Exit(`The ${side} server stopped.\n${readFileSync(log, "utf8").slice(-3000)}`);
    missing = await notReady(url);
    if (!missing) return say("green", `The ${side} server is up on ${url}`);
    await Bun.sleep(2_000);
  }
  throw new Exit(`The ${side} server isn't ready after 5 minutes: ${missing}.\n${log}:\n${readFileSync(log, "utf8").slice(-3000)}`);
}

/**
 * What the server lacks before it's ready, or "": an answer, and the scripts and styles
 * its home page links to, which the asset watchers build after the server starts.
 */
async function notReady(url: string): Promise<string> {
  try {
    const html = await (await fetch(url, { signal: AbortSignal.timeout(5_000) })).text();
    const assets = new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"?#]+)/g)].map((match) => match[1]));
    for (const path of assets) {
      const response = await fetch(url + path, { signal: AbortSignal.timeout(5_000) });
      await response.arrayBuffer();
      if (!response.ok) return `${path} answers ${response.status}`;
    }
    return "";
  } catch {
    return `${url} doesn't answer`;
  }
}

/** Whether a saved pid is still a server: after a reboot, it may be another program's. */
function isServer(pid: number | undefined): pid is number {
  if (!pid) return false;
  const ps = Bun.spawnSync(["ps", "-o", "args=", "-p", String(pid)]);
  return ps.success && ps.stdout.toString().includes("phx.server");
}

/** Stops the server with everything it started, and waits until its port is free. */
async function stop(pid: number, port: number) {
  if (!isServer(pid)) return;
  signalGroup(pid, "SIGTERM");
  for (let i = 0; i < 50; i++) {
    if (!isServer(pid) && !(await portTaken(port))) return;
    await Bun.sleep(200);
  }
  signalGroup(pid, "SIGKILL");
}

function signalGroup(pid: number, signal: NodeJS.Signals) {
  try {
    process.kill(-pid, signal);
  } catch {
    // the group ended on its own
  }
}

// --- The commands ---------------------------------------------------------------

async function up(run: Run, base?: string) {
  const earlier = readJson<State>(statePath(run.out));
  if (earlier?.up_pid && alive(earlier.up_pid)) {
    throw new Exit(`A stage up for this branch is still running (pid ${earlier.up_pid}): wait for it to finish.`);
  }
  if (SIDES.some((side) => isServer(earlier?.pids?.[side]))) {
    throw new Exit("A run is already up for this branch: run `pr-screenshots stage down` first.");
  }
  // What is left is an up that stopped halfway: this one starts over, on the same claims
  checkReadsEnv("after", run.checkout);
  // Before minutes of compiling, not after
  await postgres(run, "SELECT 1").catch((error) => {
    const db = dbEnv(run);
    throw new Exit(`Can't reach Postgres at ${db.DB_HOST ?? "localhost"}:${db.DB_PORT ?? 5432}: ${error.message}. Start it first.`);
  });
  // .stage first: the claims hold while it exists, until down
  mkdirSync(join(run.out, ".stage"), { recursive: true });
  const { after, before, setup: setupDebugger } = await claimBlock(run.out, portTaken);

  const logs = join(run.out, "logs");
  rmSync(logs, { recursive: true, force: true });
  mkdirSync(logs, { recursive: true });

  const { ref, sha } = mergeBase(run.checkout, base ?? baseBranch(run.checkout));
  say("blue", `Before: ${ref} at ${sha.slice(0, 7)}. After: this checkout, as it is on disk.`);
  const kept = claim(`${run.project}.base`, run.out);
  const state: State = {
    base: ref,
    base_sha: sha,
    before_dir: kept ? keptBase(run) : join(run.out, ".stage", "base"),
    ports: { after, before },
    setup_debugger: setupDebugger,
    pids: {},
    up_pid: process.pid,
  };
  writeJson(statePath(run.out), state);
  if (!kept) say("yellow", "Another run has this project's kept worktree: the before side gets a throwaway one.");
  checkoutBase(run, state.before_dir, sha);
  checkReadsEnv("before", state.before_dir);
  copyBuild(mainCheckout(run.checkout), run.checkout);
  copyBuild(run.checkout, state.before_dir);

  // The mix commands of the setup get a LiveDebugger port of their own, away from the servers'
  const setup = liveDebugger(setupDebugger);
  say("blue", "Fetching and compiling both sides; the template is built once the after side is");
  try {
    await Promise.all([
      build(run, state, "after", setup).then(() => buildTemplate(run, setup)),
      build(run, state, "before", setup),
    ]);
  } catch (error) {
    for (const pid of running) signalGroup(pid, "SIGTERM");
    throw error;
  }

  const started = { after: await startServer(run, state, "after"), before: await startServer(run, state, "before") };
  state.pids = { after: started.after.pid, before: started.before.pid };
  delete state.up_pid;
  writeJson(statePath(run.out), state);
  for (const side of SIDES) await waitForServer(run, side, started[side], baseUrl(state, side));
}

async function down(run: Run) {
  const state = readJson<State>(statePath(run.out));
  for (const side of SIDES) {
    if (!state?.pids?.[side]) continue;
    await stop(state.pids[side], state.ports?.[side].http ?? 0);
    say("blue", `Stopped the ${side} server`);
  }
  // With Postgres down, the rest still goes, so the next up can start
  for (const target of ["template", ...SIDES] as const) {
    await dropDb(run, target).catch((error) => say("yellow", `Couldn't drop ${dbName(run, target)}: ${error.message}`));
  }
  // The kept worktree stays for the next run; a throwaway one goes
  const throwaway = join(run.out, ".stage", "base");
  if (existsSync(throwaway)) git(["worktree", "remove", "--force", throwaway], run.checkout);
  git(["worktree", "prune"], run.checkout);
  rmSync(join(run.out, ".stage"), { recursive: true, force: true });
  release(run.out);
  say("green", "Down: servers stopped, databases dropped, ports and worktree let go");
}

/**
 * Restarts each side's server on fresh data, on the same ports. A running server's
 * connection pool would keep failing on the connections that dropping its database cut.
 * With template, builds the template again first.
 */
export async function reset(run: Run, sides: Side[], { template = false } = {}) {
  const state = servers(run.out);
  if (template) await buildTemplate(run, liveDebugger(state.setup_debugger));
  const started: Partial<Record<Side, Subprocess>> = {};
  for (const side of sides) {
    await stop(state.pids[side], state.ports[side].http);
    started[side] = await startServer(run, state, side);
    state.pids[side] = started[side].pid;
  }
  writeJson(statePath(run.out), state);
  for (const side of sides) await waitForServer(run, side, started[side]!, baseUrl(state, side));
}

function status(run: Run) {
  const state = readJson<State>(statePath(run.out));
  if (!state?.before_dir) return say("yellow", "Nothing is up for this branch.");
  console.log(`Before: ${state.base} at ${state.base_sha.slice(0, 7)}, in ${state.before_dir}`);
  if (state.up_pid && alive(state.up_pid)) console.log(`stage up is still starting the run (pid ${state.up_pid})`);
  for (const side of SIDES) {
    const pid = state.pids[side];
    console.log(`${side.padStart(6)}: ${isServer(pid) ? "up" : "stopped"} on ${baseUrl(state, side)}${pid ? ` (pid ${pid})` : ""}`);
  }
}

export async function main(argv: string[]) {
  const options = { base: { type: "string" }, template: { type: "boolean" } } as const;
  const { values, positionals } = parseArgs({ args: argv, options, allowPositionals: true });
  const [command, ...sides] = positionals;
  const run = currentRun();
  if (command === "up") return up(run, values.base);
  if (command === "down") return down(run);
  if (command === "status") return status(run);
  if (command === "reset") {
    if (sides.some((side) => !SIDES.includes(side as Side))) throw new Exit("Reset which sides? Name before, after or both.");
    return reset(run, sides.length ? (sides as Side[]) : SIDES, { template: values.template });
  }
  throw new Exit(usage);
}
