// Type checks every script with `bun check`. Part of `pr-screenshots test`.
//
// `bun check` can't follow an import that names a version, such as pngjs@7.0.0. So Bun
// installs each package the scripts import, at the version their imports name, into a
// folder of its own in /tmp, with Bun's types. playwright-core comes at the version of
// the nix shell's browsers (PLAYWRIGHT_VERSION), as page.ts imports it. A tsconfig.json
// there maps each import to that copy.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Exit, ROOT_DIR, SCRIPTS_DIR, say } from "./common.ts";

const BUN_CHECK_SINCE = "1.4.4";

// Packages with no types of their own, and the package that has them
const TYPES: Record<string, [string, string]> = { pngjs: ["@types/pngjs", "6.0.5"] };

const scripts = () => readdirSync(SCRIPTS_DIR).filter((file) => file.endsWith(".ts"));

/** Each package the scripts import with a version, such as { pngjs: "7.0.0" }. */
export function versionedImports(sources: string[]): Record<string, string> {
  const found: Record<string, string> = {};
  for (const source of sources) {
    // Only an import statement at the start of a line, so not one quoted in a string
    const imports = /^import\b[^;]*?\bfrom "((?:@[^/"]+\/)?[^@/"]+)@(\d[^/"]*)[^"]*"/gm;
    for (const [, name, version] of source.matchAll(imports)) {
      if (found[name] && found[name] !== version) {
        throw new Exit(`The scripts import ${name} at ${found[name]} and at ${version}: pick one.`);
      }
      found[name] = version;
    }
  }
  return found;
}

/** Installs the packages once per set of versions; a run that finds them reuses them. */
function install(packages: Record<string, string>): string {
  const dependencies: Record<string, string> = { "@types/bun": Bun.version, ...packages };
  for (const name of Object.keys(packages)) {
    if (TYPES[name]) dependencies[TYPES[name][0]] = TYPES[name][1];
  }
  const manifest = JSON.stringify({ private: true, dependencies }, null, 2);
  const folder = join(ROOT_DIR, ".typecheck", Bun.hash(manifest).toString(36));
  if (existsSync(folder)) return folder;

  // Installs next to it, then renames, so two runs at once never share a half install
  const temporary = `${folder}.${process.pid}`;
  mkdirSync(temporary, { recursive: true });
  writeFileSync(join(temporary, "package.json"), manifest);
  const result = Bun.spawnSync([process.execPath, "install", "--silent"], { cwd: temporary, stderr: "pipe" });
  if (!result.success) {
    rmSync(temporary, { recursive: true, force: true });
    throw new Exit(`Installing the packages' types failed: ${result.stderr.toString().trim()}`);
  }
  try {
    renameSync(temporary, folder);
  } catch {
    rmSync(temporary, { recursive: true, force: true }); // another run got there first
  }
  return folder;
}

export function typecheck() {
  // A project whose nixpkgs is pinned to an older Bun still runs the tests
  if (Bun.semver.order(Bun.version, BUN_CHECK_SINCE) < 0) {
    return say("yellow", `Skipped the type check: bun check needs Bun ${BUN_CHECK_SINCE} or later, and this is ${Bun.version}.`);
  }
  const playwright = process.env.PLAYWRIGHT_VERSION;
  if (!playwright) throw new Exit("PLAYWRIGHT_VERSION isn't set: run this in the project's nix shell (direnv, or `nix develop`).");
  const files = scripts();
  const packages = {
    ...versionedImports(files.map((file) => readFileSync(join(SCRIPTS_DIR, file), "utf8"))),
    "playwright-core": playwright,
  };
  const modules = join(install(packages), "node_modules");
  const paths: Record<string, string[]> = {};
  for (const [name, version] of Object.entries(packages)) {
    const path = join(modules, TYPES[name]?.[0] ?? name);
    for (const specifier of [name, `${name}@${version}`]) {
      paths[specifier] = [path];
      paths[`${specifier}/*`] = [join(path, "*")];
    }
  }
  const config = {
    compilerOptions: {
      strict: true,
      noEmit: true,
      target: "esnext",
      module: "preserve",
      moduleResolution: "bundler",
      allowImportingTsExtensions: true,
      skipLibCheck: true,
      types: ["bun"],
      paths,
    },
    include: [SCRIPTS_DIR],
  };
  // One config for each checkout, as each one's scripts are in another folder
  const tsconfig = join(modules, "..", `tsconfig.${Bun.hash(SCRIPTS_DIR).toString(36)}.json`);
  writeFileSync(tsconfig, JSON.stringify(config, null, 2));
  const check = Bun.spawnSync([process.execPath, "check", "--no-pretty", "-p", tsconfig], { stderr: "pipe" });
  const output = `${check.stdout}${check.stderr}`.trim();
  if (!check.success) throw new Exit(`Type errors in the scripts:\n${output}`);
  say("green", `${files.length} scripts type check`);
}
