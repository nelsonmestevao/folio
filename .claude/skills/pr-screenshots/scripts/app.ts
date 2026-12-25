// What Folio needs from pr-screenshots. The other scripts are the same in every
// project that has the skill; this file, APP.md, plan.example.json and
// setup.example.exs are the app's own.

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { type App, currentRun, Exit, mainCheckout, readJson, type Run, type Side, type State, statePath } from "./common.ts";

/** The people that FolioWeb.FakeGoogle offers, and "nobody" for a page that is signed out. */
const PEOPLE = ["ines@example.com", "tomas@example.com", "nobody"];

// Where the sign-in leads back to
const LANDING = "/icons/icon-192.png";

/** The value of a setting in the shell, else in the .env files that stage.ts reads too. */
function setting(run: Run, name: string): string | undefined {
  if (process.env[name] !== undefined) return process.env[name];
  let found: string | undefined;
  for (const folder of new Set([mainCheckout(run.checkout), run.checkout])) {
    for (const file of [".env", ".env.dev", ".env.dev.local"].map((file) => join(folder, file))) {
      if (!existsSync(file)) continue;
      const line = new RegExp(`^\\s*(?:export\\s+)?${name}\\s*=\\s*(.*)$`, "gm");
      for (const [, value] of readFileSync(file, "utf8").matchAll(line)) found = value.trim();
    }
  }
  return found;
}

// stage.ts looks for Postgres on 5432 unless told another port. Folio's own is on 5435,
// and another project's may be on 5432.
const here = currentRun();
if (setting(here, "DB_PORT") === undefined) process.env.DB_PORT = "5435";

/** The books' files, beside the database they belong to. `stage down` deletes them. */
const storage = (run: Run, target: Side | "template") => join(run.out, ".stage", "storage", target);

export const app: App = {
  // After deps.get: the asset tools and the packages of app/ and assets/ too
  build: ["assets.setup", "bun.deps.get", "compile"],

  template: () => [["ash.setup"], ["ecto.seed"]],

  reads: ["STORAGE_PATH", "GOOGLE_REDIRECT_URI"],

  prepare(run, target) {
    // It wins over DB_NAME, so the servers would use the database it names
    if (setting(run, "DATABASE_URL")) throw new Exit("DATABASE_URL is set, in the shell or in a .env file: take it out for this run.");

    // Each side starts with its own copy of the template's files, as of its database
    if (target !== "template") {
      rmSync(storage(run, target), { recursive: true, force: true });
      cpSync(storage(run, "template"), storage(run, target), { recursive: true });
    } else {
      mkdirSync(storage(run, target), { recursive: true });
    }

    // The fake Google sends people back to the address the shots use: the cookie for
    // signing in belongs to one host name, and the default is localhost.
    const state = readJson<State>(statePath(run.out));
    const port = target === "template" ? undefined : state?.ports[target].http;
    return {
      STORAGE_PATH: storage(run, target),
      // Empty counts as missing, and without an ID people sign in through the fake Google
      GOOGLE_CLIENT_ID: "",
      GOOGLE_REDIRECT_URI: port ? `http://127.0.0.1:${port}/auth/user/google/callback` : "",
    };
  },

  context: {
    // Playwright waits for a page with eval, which Folio's Content-Security-Policy refuses
    bypassCSP: true,
  },

  planKeys: {
    sign_in_as: { must: `one of ${PEOPLE.join(", ")}`, holds: (value) => PEOPLE.includes(value) },
  },

  // Through the fake Google, which asks for no password
  async signIn(page, url, plan) {
    // Without a graphics chip the browser draws the shelf slowly, and a step has to wait for it
    page.context().setDefaultTimeout(40_000);
    const email = String(plan.sign_in_as ?? PEOPLE[0]);
    if (email === "nobody") return;
    try {
      // It leads back to a small picture, so the shelf isn't drawn twice
      await page.goto(`${url}/auth/user/google?return_to=${LANDING}`);
      await page.click(`li:has-text("${email}") a`);
      await page.waitForURL(url + LANDING);
    } catch (error) {
      throw new Exit(`Signing in as ${email} on ${url} failed: ${(error as Error).message}`);
    }
  },
};
