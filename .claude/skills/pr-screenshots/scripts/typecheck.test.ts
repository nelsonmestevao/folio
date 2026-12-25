import { describe, expect, test } from "bun:test";
import { versionedImports } from "./typecheck.ts";

describe("versionedImports", () => {
  test("reads each package's version, with a path after it or a scope before it", () => {
    const sources = [
      'import Ajv2020 from "ajv@8.17.1/dist/2020";\nimport type { Page } from "playwright-core@1.64.1";',
      'import { x } from "@scope/pkg@2.0.0";\nimport { join } from "node:path";\nimport { say } from "./common.ts";',
    ];
    expect(versionedImports(sources)).toEqual({ ajv: "8.17.1", "playwright-core": "1.64.1", "@scope/pkg": "2.0.0" });
  });

  test("stops on two versions of one package", () => {
    const sources = ['import Ajv from "ajv@8.17.1";', 'import type { ErrorObject } from "ajv@8.18.0";'];
    expect(() => versionedImports(sources)).toThrow(/ajv at 8.17.1 and at 8.18.0/);
  });

  test("reads an import over several lines, and skips one quoted in a string", () => {
    const source = 'import {\n  chromium,\n  type Page,\n} from "playwright-core@1.64.1";\nconst text = \'import x from "ajv@1.0.0"\';';
    expect(versionedImports([source])).toEqual({ "playwright-core": "1.64.1" });
  });
});
