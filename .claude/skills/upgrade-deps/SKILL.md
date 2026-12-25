---
name: upgrade-deps
description: Upgrade Folio's Hex and npm packages without breaking CI. Use when asked to upgrade, update or bump dependencies (all of them or named packages), or to clear a `mix hex.audit`, `mix deps.audit` or `bun audit` advisory. Upgrades Hex packages with `mix igniter.upgrade`, checks every library change that reaches the app's code, runs every step of .github/workflows/ci.yml locally, and writes a plain-English changelog with a link for each package.
argument-hint: "[package ...] (default: every package that has an update)"
---

# Upgrade dependencies

Three rules hold for every upgrade, one package or fifty:

1. **The pipeline stays green.** CI passes on `main` before you start and on the branch when you finish. You never get there by making a check weaker.
2. **Every library change that reaches our code is checked.** Reading "fixes a bug in X" is not a check. Find where the app uses X, and run something that shows it still works.
3. **Every package that moved gets a changelog entry:** what changed, in plain English, with a link to that version's changelog.

Work through the steps in order, and keep notes as you go. The changelog, the PR description and the report all come from them.

With package names as arguments, upgrade only those. Without, upgrade every Hex and npm package that has an update.

## 1. Before you change anything

- **Start clean, on a new branch from `main`.** `git status` must show no changes: upgrade tasks edit code, and you need to tell their edits from yours. Run `git fetch origin main` and branch from `origin/main`. A new worktree has no packages yet: run `mix deps.get` and `mix bun.deps.get`.
- **Check that `main` is green:** `gh run list --workflow CI --branch main --limit 1 --json conclusion,headSha,url`. If it is red, read why with `gh run view <id> --log-failed`. A new advisory from `mix hex.audit` is a common cause, and then the upgrade is the fix: say so in the PR title. For any other failure, tell the user before you go on. You can't tell what you broke from what was broken already.
- **Check that `psql` matches the Postgres image.** See "Keep `psql` and the Postgres image on one version" at the end of this file. If they differ, tell the user before you go on.
- **List what is out of date.** `mix hex.outdated` exits 1 when it finds something. That is not an error.

  ```sh
  mix hex.outdated
  mix bun app outdated
  mix bun assets outdated
  ```

- **Read [HELD_BACK.md](HELD_BACK.md),** the packages that stay behind their newest version. For each one, run the check under "Moves when". If it has happened, the package is part of this upgrade.
- **Find the temporary pins:** `grep -n 'TODO: remove' mix.exs`, and the `overrides` in `app/package.json` and `assets/package.json`. Each one waits for a release. Note which ones this upgrade may let you remove (step 5).

## 2. Hex packages: `mix igniter.upgrade`

```sh
mix igniter.upgrade --all --yes 2>&1 | tail -n 30
```

Use this, not `mix deps.update`. It updates the packages the same way, then runs each package's own upgrade task (`mix <package>.upgrade <from> <to>`), which rewrites our code for the new version: a renamed function, a moved config key. `mix deps.update` skips those, and leaves you to find them in the changelog.

The task draws a spinner, so keep only the end of its output. The end has two notices to save for the report: "Upgraded packages", with each old and new version, and the packages that "did not have upgrade tasks".

- **Named packages:** `mix igniter.upgrade ash ash_postgres --yes`.
- **A version outside the range in `mix.exs`** ("Update not possible" in `mix hex.outdated`): `mix igniter.upgrade oban@3.0 --yes` changes `mix.exs` too. `mix hex.outdated oban` shows which package holds it back. A routine run tries these too, unless `HELD_BACK.md` says why not. Do them one at a time, after the in-range upgrade is green (step 5), so a failure points at one package.
- **igniter itself.** When the update includes `igniter`, `glob_ex`, `rewrite`, `sourceror` or `spitfire`, the task stops with "Cannot upgrade igniter or its dependencies" and prints a `mix igniter.apply_upgrades ...` command. The lock file is already updated. Run the command it printed, with `--yes`.
- **Git dependencies.** `ash_storage` is pinned to one commit. Read every commit after it, set the new `ref` in `mix.exs` by hand, and run `mix deps.get`.
- **Read what the upgrade tasks changed.** Run `git status`. Any changed file besides `mix.lock` (and `mix.exs`, for a version you asked for) is an upgrade task's edit. Read each one until you can say what it does and why. List them in the PR.
- **When the task fails.** It puts `mix.exs` and `mix.lock` back. The usual cause is a new version our code does not compile with. Find the package in the error. Upgrade the rest with `mix igniter.upgrade --all --except <package> --yes`. Then take that package alone: `mix deps.update <package>`, fix the compile errors the way its upgrade guide says, and run its upgrade task with `mix igniter.apply_upgrades <package>:<from>:<to> --yes`. Say in the PR that `igniter.upgrade` could not do it, and why.

Then bring the generated files up to date:

```sh
mix usage_rules.sync --yes   # packages ship new usage rules: commit what changes in .claude/skills/ and AGENTS.md
mix ash.codegen --check
```

If `mix ash.codegen --check` fails, run `mix ash.codegen` and look at `git status`. Changes to `app/lib/rpc.ts` and `app/lib/types.ts` belong to the upgrade: read the diff, since it shows what the frontend now gets. A new migration or resource snapshot means the new version changes the database. Stop and ask the user.

## 3. npm packages

```sh
mix bun app update
mix bun assets update
```

This moves each package to the newest version its range in `package.json` allows, and writes the new range and `bun.lock`. Always go through `mix bun`, never plain `bun`, and never use `--interactive`.

- **A version outside the range** ("Latest" is higher than "Update" in `outdated`): `mix bun app update --latest <package>`. A routine run tries these too, unless `HELD_BACK.md` says why not. One at a time, after the in-range update is green.
- **Exact versions.** A version with no `^` is pinned on purpose, and `update` leaves it alone. Leave `playwright` where it is: it follows nixpkgs (see `AGENTS.md`). Move the others, like `three` and `pdfjs-dist`, by hand: set the new exact version in `package.json`, run `mix bun app install`, and read every release in between.
- **`tailwindcss` is in both `app/` and `assets/`.** Keep it at the same version in both.
- **`@types/three` follows `three`,** and `@tanstack/query-core` follows `@tanstack/react-query`. Move each pair together.
- **When `pdfjs-dist` moves,** copy its `cmaps` and `standard_fonts` to `priv/static/pdfjs/` again.
- **When `tailwindcss` moves,** set `config :tailwind, version:` in `config/config.exs` to the same version and run `mix assets.setup`, which fetches that binary.
- **When bun itself moves** (only when the user asks: see the end of this file), three places move together: `config :bun, version:` in `config/config.exs`, `bun-version` in `.github/workflows/ci.yml` and `@types/bun` in `app/package.json`.

## 4. Read what changed, and check it

List every package that moved:

```sh
mix run --no-start .claude/skills/upgrade-deps/scripts/lock_changes.exs
```

It compares `mix.lock` and both `bun.lock` files with `main`. For each package it prints:

- the old and new version, and whether we name the package ourselves (direct) or another package brings it (transitive);
- `changelog:` a link to the new version's changelog, which it has checked;
- `notes:` a file in `tmp/upgrade-deps/notes/` with the notes of every version after the old one, up to the new one. The line names the versions the file holds.

npm packages that no `package.json` names are counted, not listed, unless you add `--all`. Add `--no-compile` after `mix run` if the app does not compile yet.

**Read each notes file from top to bottom.** A package that moved eight versions has eight sections, and the breaking change may be in the third. When the line says "NONE COLLECTED", the script could not cut the notes out: read the changelog it points to, and find the versions in between yourself (`gh release list --repo <owner>/<repo>`).

**A package with no changelog gets a `commits:` line,** a link to the commits between the tags of its two versions, and its notes file holds their titles. A title says where to look, not what changed. Open the code diff for each one that could reach the app. A security fix often shows up only there.

**The run ends with what it could not do, in capitals:** "NO CHANGELOG FOUND", "NO NOTES COLLECTED" and "WARNING". Deal with each one before you go on. A warning about `gh` or the network means links and notes are missing that do exist: fix the cause and run it again.

Sort each entry in the notes into one of four kinds:

| Kind | What you do |
|---|---|
| Breaking change, removed or renamed API, changed default, deprecation | Find every use with `grep` in `lib/`, `app/`, `config/` and `test/`. Change our code the way the notes say, or show that nothing uses it. A deprecation warning fails CI, which compiles with `--warnings-as-errors`. |
| Changed behaviour, or a bug fix, in something the app uses | Find the test that runs our use of it, and see it pass. If none does, check by hand: `mix run -e`, a throwaway test, or the page on a dev server. Write down what you ran and what you saw. |
| Security fix | Say whether the app was exposed: does it use the affected feature? Link the advisory. |
| New feature, docs, internal change, or a fix in something the app does not use | No check. It gets one line in the changelog, or none. |

"The app does not use it" needs proof too: the `grep` that found nothing. For a transitive package, find who brings it (`mix deps.tree`, or `mix bun app why <package>`) and check how that package uses it.

Write the result next to the entry, as a fact a reviewer can test. For example:

> localize 1.11 now picks a locale the way ICU does. With `en` and `pt`, `pt-BR` still gives `pt`, and `en-GB` gives `en`.

Not "should be fine", and not "tests pass". If you could not check something, say so in the same place: "I did not open a book by hand."

A change in what a user can do is not yours to accept: a control that moved or went away, a new step, a different default, other data on a page. Ask the user (AskUserQuestion), with the entry and what would change.

A small change in looks does not need a question, such as a redrawn icon or a few pixels of spacing. It needs a picture. Find one screen that shows it and take a screenshot before and after the upgrade, the way the `pr-screenshots` skill does. Put both in the PR under `## Screenshots`. If you can't take them, say so under `## Testing` and name the screen, so the reviewer can look.

## 5. Run the pipeline

`.github/workflows/ci.yml` is the source of truth. `mix ci` runs the commands of its backend and frontend jobs, and a test fails when the two differ. The E2E job is its own command:

```sh
mix ci                                               # the backend and frontend jobs, command for command
nix develop --quiet --command mix test.e2e --trace   # the E2E job
```

`mix ci` stops at the first step that fails. Fix it and run again, until the whole run passes. It only checks. When it fails on formatting, `mix precommit` fixes it. `mix precommit` writes neither the Ash codegen nor the usage rules: run `mix ash.codegen` and `mix usage_rules.sync --yes` for those, as in step 2.

The tests start Postgres in a container, so Docker must be running. `mix test.e2e` needs the project's nix shell, which an agent's shell does not load by itself. It uses port 4002, so run one at a time. Give each of these a 10-minute timeout.

Run `mix ci.backend` after step 2 and `mix ci.frontend` after step 3, so a failure points at the half that caused it. Then run everything once more at the end, after your last change.

**CI compiles for production, but does not build a release.** Build one yourself, as "Build it" in `README.md` says, when the update moves a package with native code, `tailwindcss`, or a major version of anything that runs in production. Then run `mix phx.digest.clean --all`. Name it under "Testing" in the PR.

### When a check fails

1. **Is it new?** Compare with `main`. The E2E run logs a few errors on `main` too. Report only what the upgrade added.
2. **Find the package.** The error often names it. If not, cut the update in half: start again from the `mix.lock` on `main` (`git show origin/main:mix.lock > mix.lock`, then `mix deps.get`), upgrade half of the packages by name, and run the failing check again.
3. **Read that package's notes for the cause,** and fix our code the way they say. A test that fails after an upgrade is showing you a change in behaviour. Change what the test expects only when the notes say the new behaviour is meant, and say so in the PR.
4. **Or hold the package back.** If the fix is more than a few lines, or needs a decision, leave that package at its old version and upgrade the rest (`--except <package>`; for npm, put the old version back in `package.json`). If you must narrow a range in `mix.exs` to keep it there, add a `# TODO: remove once ...` comment, like the ones already there. That comment is the pin's record, and step 1 finds it, so don't list it in `HELD_BACK.md` too. Add any other package you hold back to `HELD_BACK.md`, with the error and what has to happen first.

### When the fix is in policies or sign-in

A fix there decides who can read what, so the user decides it, even when it is one line. This covers a resource's `policies`, the `actor` and `authorize?` options of a read or an aggregate, and the sign-in code in `Folio.Accounts`.

Don't hold the package back to avoid the question when the upgrade fixes an advisory, and don't ask with nothing to show. Do the work first:

1. Write the smallest fix, and a test that fails without it.
2. Add a test for what the fix could open up: one person, and the notes of another.
3. Run the whole pipeline.
4. Then ask (AskUserQuestion), before you commit or push. Show the diff. Say what the library changed, which rows the fix lets a read see, why that is no more than before, and what the other ways are. Holding the package back is one of them: say what it leaves open.

Ask even when the user already told you to open the PR. They said yes before this fix was there.

### Never make a check weaker to get it green

Without the user's yes, do not:

- add an advisory to `ignore_advisories` in `mix.exs`;
- lower the coverage threshold;
- skip, delete or loosen a test;
- silence a type error from a package's new types with `as any`, `@ts-ignore` or `@ts-expect-error`;
- change `ci.yml` to drop or soften a step.

If one of these looks like the only way, ask (AskUserQuestion) and say what it costs.

The other way round is welcome. Try each temporary pin from step 1: take out the `ignore_advisories` entry, the package pinned under a `TODO`, or the `overrides` line. Then run `mix deps.get` or `mix bun app install`, and the audits (`mix hex.audit`, `mix deps.audit`, `mix bun.deps.audit`). If they pass without it, leave it out and say so in the PR.

## 6. Write the changelog

The changelog goes in the PR description, and only there. It has one entry for each package the script listed, direct or transitive. An npm package you moved on purpose through `overrides` gets one too.

Every entry has the name, the old and new version, and the link the script printed. If it printed "NO CHANGELOG FOUND", look in the repository for release notes. If there are none, link the code diff and say "no changelog, code diff only".

Sort the packages into two groups, so the entries a reviewer must read stand out:

1. **A change reaches the app, or the release fixes a security problem.** These come first. Each gets a heading and one to four bullets.
2. **No change reaches the app.** These come last, under that heading, in one line each: a few words on what the release does, or why it does not reach us.

For the bullets of the first group:

- **Write in plain English,** for a teammate who has never opened that library. Say what changes for someone who uses it, not what the commit did: "`t()` is about 30% faster", not "refactor resolver internals". Keep the real names of functions and options, in backticks. Lead with what reaches the app.
- **Each entry you checked in step 4 says what you found,** after "Checked:".
- **Start a security fix with "Security:"** and give the advisory's id. It gets its bullets even when the app was never exposed: say what you checked.
- Don't copy the upstream notes, and don't list every commit. The link is there for that.

`@types/*` packages have no changelog. Put them all in one line of the second group.

```markdown
## Changelog

**localize** 1.9.0 → 1.11.0 · [changelog](https://hexdocs.pm/localize/1.11.0/changelog.html)

- Picks a locale the way ICU does. Checked: with `en` and `pt`, `pt-BR` still gives `pt`, and `en-GB` gives `en`.
- `best_match/3` is 15 to 25 times faster.

**some_server** 1.4.0 → 1.4.1 · [changelog](https://example.com/some_server/changelog)

- Security: a request can no longer send two lengths for its body. Checked: Folio takes uploads through it, so the fix applies to us.

**No change reaches the app**

- **gettext** 1.0.2 → 1.1.0 · [changelog](https://hexdocs.pm/gettext/1.1.0/changelog.html): `mix gettext.merge` is faster. Nothing changes while the app runs.
- **some-hooks** 2.0.4 → 2.0.9 · [changelog](https://example.com/some-hooks/changelog): fixes in a hook that nothing in `app/` uses.
- **@types/bun**, **@types/react**: patch releases, types only.
```

The commit message does not repeat the changelog. It says why the upgrade was made, names each change you made by hand, and lists the versions.

```text
chore: upgrade dependencies to fix two security advisories

`mix hex.audit` reported new advisories in ash and yaml_elixir.

Upgraded:
* ash 3.39.0 => 3.39.1
* yaml_elixir 2.12.2 => 2.13.0
```

## 7. Commit, open the PR, watch CI

First bring `HELD_BACK.md` up to date, so it goes in the same commit: add what you held back, and take out what moved.

Don't commit, push or open a PR until the user says so. If the request did not already say it, ask once, here.

Write the PR for a teammate who knows the app but not this change:

- **Title:** `chore: upgrade dependencies`. When the upgrade clears an advisory, name it: `chore: update ash to 3.39.0 to fix three security advisories`.
- **`## Summary`:** how many packages moved and with which command; each code change an upgrade task made; the changes that reach the app and what you checked; the security fixes; the temporary pins you removed. Then **Held back**: each package that stays, its version and why, in a line each.
- **`## Changelog`:** from step 6.
- **`## Testing`:** only what CI does not show: what you checked by hand, the release build, and what you did not test.
- **`## Screenshots`:** only when a package changes how a screen looks (step 4).

The work is done when CI is green on the PR, not when it is green on your machine.

```sh
gh pr checks <n> --watch
```

All three jobs must pass: "Backend Tests and Checks", "Frontend Tests and Checks" and "End-to-End Tests". If one fails, read it with `gh run view <run-id> --log-failed`, go back to "When a check fails", push the fix and watch again.

## 8. Report

End with a short report:

1. **Upgraded:** each package, old and new version.
2. **Code changes:** what the upgrade tasks rewrote, and what you changed by hand.
3. **Checked:** the library changes that reach the app, and what you saw.
4. **Held back:** each package, why, and what unblocks it.
5. **Pipeline:** one row for each step, pass or fail, locally and on the PR.
6. **Not tested, and open decisions.**

## Not part of a routine upgrade

These move only when the user asks, each in its own PR, under the same three rules:

- the bun and esbuild binaries (`config :bun` and `config :esbuild` in `config/config.exs`);
- Elixir and Erlang (`.tool-versions`);
- nixpkgs (`flake.lock`) and the `playwright` npm package, which move together (see `AGENTS.md`). nixpkgs also brings `psql`, so the Postgres image may have to move with it (see below);
- the actions in `.github/workflows/ci.yml`;
- Postgres: the image in `.config/docker/compose.dev.yml` and `lib/mix/tasks/with_containers.ex`, `postgresql_19` in `flake.nix`, `min_pg_version` in `lib/folio/repo.ex`, and the "PostgreSQL 19" in `README.md`.

### Keep `psql` and the Postgres image on one version

The `psql` in the nix shell comes from `postgresql_19` in nixpkgs. Its version moves when `flake.lock` moves, even though `flake.nix` doesn't change. The database runs the image `postgres:<version>-alpine<n>`, named in `.config/docker/compose.dev.yml` and `lib/mix/tasks/with_containers.ex`. Keep `psql` and the image on the same version, minor release included: `psql` 19.0 with `postgres:19.0-…`.

Compare them:

```sh
nix develop --quiet --command psql --version
grep -n 'postgres:[0-9]' .config/docker/compose.dev.yml lib/mix/tasks/with_containers.ex
```

The two image tags must be the same, and their version must be the one `psql` prints.

- **When nixpkgs moves,** run the comparison after `nix flake update nixpkgs`. If `psql` changed, say from 19.0 to 19.1, move the image tag to the same version in both files, in the same PR. Check that the tag exists with `docker pull postgres:<tag>`, and run `mix ci` and `mix test.e2e`: the tests start the new image.
- **When the Postgres image moves,** pick a version that nixpkgs has, and change `postgresql_<major>` in `flake.nix` for a new major version. Run the comparison again.
