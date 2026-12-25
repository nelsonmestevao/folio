// The pr-screenshots command, which nix/default.nix adds to the project's nix shell:
//
//   pr-screenshots <command> [options]
//
// A command is loaded only when asked for, so check and stage never load Playwright.

import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { currentRun, Exit, SCRIPTS_DIR, say } from "./common.ts";
import { loadPlan } from "./plan.ts";

const USAGE = `Usage: pr-screenshots <command> [options]

Commands:
  init      Make this branch's run folder and its plan.json, and say where they are
  stage     Start, reset and stop the before and after servers
  check     Check plan.json, without the servers
  shoot     Take the plan's shots on both servers
  record    Record the plan's video on the after server
  publish   Put the shots and the video in the PR description
  test      Run the scripts' own tests, and type check them

Run a command with --help for its options.`;

type Command = { usage: string; main: (argv: string[]) => Promise<unknown> };

async function runCommand(command: Command, argv: string[]) {
  if (argv.includes("--help") || argv.includes("-h")) return console.log(command.usage);
  try {
    await command.main(argv);
  } catch (error) {
    // An option the command doesn't take, from node's parseArgs
    const wrongOption = String((error as any)?.code).startsWith("ERR_PARSE_ARGS");
    throw wrongOption ? new Exit(`${(error as Error).message}\n\n${command.usage}`) : error;
  }
}

/** Makes the run folder, with a plan.json to start from, and prints where things go. */
function init() {
  const { out } = currentRun();
  const plan = join(out, "plan.json");
  const fresh = !existsSync(plan);
  mkdirSync(out, { recursive: true });
  if (fresh) copyFileSync(join(dirname(SCRIPTS_DIR), "plan.example.json"), plan);
  console.log(`Run folder: ${out}
plan.json:  ${plan}${fresh ? "\n            a copy of plan.example.json: rewrite it for this branch's changes" : ""}
setup.exs:  ${join(out, "setup.exs")}
            only for data the template lacks: start from setup.example.exs (APP.md says what the template has)
Next: pr-screenshots check, then pr-screenshots stage up`);
}

function check() {
  const { out } = currentRun();
  loadPlan(out);
  say("green", `${join(out, "plan.json")} is fine`);
}

// bun test doesn't install versioned imports, so the tests only cover modules without
// any. typecheck.ts covers the rest.
async function test() {
  const tests = Bun.spawnSync([process.execPath, "test"], { cwd: SCRIPTS_DIR, stdio: ["inherit", "inherit", "inherit"] });
  if (!tests.success) throw new Exit("The tests failed.", tests.exitCode ?? 1);
  (await import("./typecheck.ts")).typecheck();
}

async function main([name, ...argv]: string[]) {
  switch (name) {
    case "stage":
      return runCommand(await import("./stage.ts"), argv);
    case "shoot":
      return runCommand(await import("./shoot.ts"), argv);
    case "record":
      return runCommand(await import("./record.ts"), argv);
    case "publish":
      return runCommand(await import("./publish.ts"), argv);
    case "init":
      return init();
    case "check":
      return check();
    case "test":
      return test();
    case undefined:
    case "-h":
    case "--help":
      return console.log(USAGE);
    default:
      throw new Exit(`Unknown command ${name}.\n\n${USAGE}`);
  }
}

try {
  await main(Bun.argv.slice(2));
} catch (error) {
  if (!(error instanceof Exit)) throw error;
  say("red", error.message);
  process.exit(error.code);
}
