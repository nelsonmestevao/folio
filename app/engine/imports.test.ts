import { expect, test } from "bun:test";
import { dirname, join, relative } from "node:path";

// The engine draws without React, and React without the engine's insides. What the engine reads from lib/ counts too:
// a module there that needs React would bring it in.

const app = join(import.meta.dir, "..");
const loaders = {
  ".ts": new Bun.Transpiler({ loader: "ts" }),
  ".tsx": new Bun.Transpiler({ loader: "tsx" }),
};

/** Every file that the engine reaches, with the packages that it names. (Types leave no import.) */
async function reached() {
  const files = [...new Bun.Glob("**/*.{ts,tsx}").scanSync(import.meta.dir)]
    .filter((path) => !/\.test\.tsx?$|\.d\.ts$/.test(path))
    .map((path) => join(import.meta.dir, path));
  const packages: Record<string, string[]> = {};
  for (const file of files) {
    const loader = file.endsWith(".tsx") ? loaders[".tsx"] : loaders[".ts"];
    const named = loader.scanImports(await Bun.file(file).text()).map(({ path }) => path);
    const own = named.filter((path) => /^(\.|@\/)/.test(path));
    packages[relative(app, file)] = named.filter((path) => !own.includes(path));
    for (const path of own) {
      const from = path.startsWith("@/") ? join(app, path.slice(2)) : join(dirname(file), path);
      const found = Bun.resolveSync(from, app);
      if (!files.includes(found)) files.push(found);
    }
  }
  return packages;
}

test("nothing that the engine imports brings React in", async () => {
  const packages = await reached();
  expect(Object.keys(packages)).toContain("lib/queries.ts"); // (it looks past its own folder)
  const all = Object.entries(packages);
  expect(all.filter(([, names]) => names.some((name) => /react/.test(name)))).toEqual([]);
  expect(all.map(([file]) => file).filter((file) => /^(components|hooks)\//.test(file))).toEqual(
    [],
  );
});
