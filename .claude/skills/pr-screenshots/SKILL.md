---
name: pr-screenshots
description: Use when the user types /pr-screenshots, or asks for before/after screenshots, a demo video or visual proof of a branch's UI changes for its pull request.
---

# PR screenshots

Before/after screenshots of every UI change on this branch, and a 1–2 minute video of the new flow, in `/tmp/pr-screenshots/<project>/<branch>/`. The scripts are TypeScript, run by Bun. Run them as `pr-screenshots <command>`, from anywhere in the checkout, in the project's nix shell. **An agent's shell has no direnv, so there run each one as `nix develop --quiet --command pr-screenshots <command>`.** `stage up` takes from 30 s to 4 minutes and `record` about 2: give those two a 10-minute timeout, or run them in the background. The project's `flake.nix` gives that shell Playwright's browsers and their version (`PLAYWRIGHT_BROWSERS_PATH`, `PLAYWRIGHT_VERSION`). The skill's `nix/` folder adds ffmpeg, `gh`, an emoji font and the `pr-screenshots` command, which brings its own Bun. Each script names its packages and their versions in its imports, and Bun installs them in its own cache the first time: there is no `package.json` or `node_modules`. `pr-screenshots --help` lists the commands, and `--help` after a command its options.

The before side is the merge base with the PR's base branch (else `main`). The after side is this checkout as it is on disk, uncommitted changes included. The before side's worktree is kept in `~/.cache/pr-screenshots/<project>/base` between runs, with its build, so the next `stage up` compiles only what changed; a second run of the project at the same time gets a throwaway one. Each project and branch gets its own block of ports between 20000 and 29999, from a hash of its run's folder: the after server's port ends in 0 and the before's in 1, and they stay the same from one `up` to the next. `stage up` claims the block before it compiles, so runs of other branches and projects can start at the same time; when two hash to the same block, the later one takes the next. `pr-screenshots stage status` shows the URLs. Each server runs on its own copy of one database, so both show the same data. `mix` comes from the project's flake (`nix develop`).

**Read [APP.md](APP.md) before you write the plan.** It says what data the servers start with, how to add more, who the pages are seen as, and what to watch for in this app. The skill is shared between projects: only `APP.md`, `scripts/app.ts`, `plan.example.json` and `setup.example.exs` are the app's own. Keep the other files the same as in the other projects.

## Steps

1. **Find what changed.** Read `git diff $(git merge-base HEAD origin/<base>)` plus `git status`, where `<base>` is the PR's base (`gh pr view --json baseRefName`), else `main`. To compare with another branch or a commit, pass the same ref to `pr-screenshots stage up --base=<ref>`. List each change that can alter what a user sees: `.heex` and `~H`, components, layouts, `app.css`, JS and hooks, LiveView events and assigns, and resources whose fields a page shows. For each, list the pages **and states** that show it: modals, menus, tabs, flash messages, empty and error states, hover and focus, forms with errors. A changed shared component (`core_components.ex`, `layouts.ex`) gets at most 6 pages; name the rest in the shot captions. No UI change at all? Say so and stop.
2. **Write `plan.json`.** `pr-screenshots init` makes this branch's run folder, copies `plan.example.json` (format below) to `plan.json` there and prints both paths. Check it with `pr-screenshots check`, which needs no servers. Need data the template doesn't have? Write `setup.exs` next to it, like `setup.example.exs`. It runs once with `mix run`, on the template database, with this branch's code, so both sides get the data. Set fields no action accepts with `Ash.Seed.update!`. Tell the user the shots (id and title) and the video's outline in a few lines.
3. **Start:** `pr-screenshots stage up`. It takes a few minutes (worktree, deps, both sides compile, the template), and waits until each server serves the scripts and styles its home page links to. Change `setup.exs` later? `pr-screenshots stage reset --template` builds the data again, without compiling.
4. **Shoot:** `pr-screenshots shoot`. Then **Read every PNG** in `shots/`: no error page, no red flash you didn't mean, nothing half loaded, and the change is visible. When a step fails, the error gives the page as it was in `logs/`. Fix the plan and retake one with `pr-screenshots shoot --only=<id>`: the shots taken before stay in the PR. If that shot changes data, give it `"reset": true` so the retake starts fresh.
5. **Record:** `pr-screenshots record`. It restarts the after server on fresh data first, so nothing the shots changed carries over. The video must end up 60–120 s long. It writes a still of each chapter to `chapters/` and lists them: Read them to check the take.
6. **Stop:** `pr-screenshots stage down`, also when an earlier step failed.
7. **Report** the folder, the files in `shots/` and the video's length and size. Then ask (AskUserQuestion) whether they want to upload them to the PR.
8. **If yes**, run `pr-screenshots publish --apply`. It adds a **Screenshots** section at the end of the PR description, replacing an older one: the video (with chapters) first, then the Before | After tables with captions, folded in a `<details>` so they don't fill the page. It uploads every file they show with `gh pr edit --attach`. Without `--apply` it only writes `pr-body.md`, with local paths, to check first. If some uploads fail, run it again. Send them the PR link.

## Rules

- Both sides get the same data, URL, viewport and steps. Only the code differs.
- The scripts' own databases only, never the dev database. The shots end up on GitHub: APP.md says what data is safe to show.
- Pairs that look the same are left out of the PR and listed as "No visible change". Up to 500 pixels that differ by 8 levels or less count as the same: that's Chrome's noise. Don't try to force a difference.
- The video shows the after side only: 1920×1200 (390×844 with `"device": "phone"`), 60–120 s, under 10 MB, one take. Captions are in English, like the PR. Keep each `pause` at 3000 ms or less: fill the time with more of the flow (the context before the change, a second case, the result), never with dead air.
- The shots show a bug that isn't this branch's change? Tell the user at the end; don't fix it in this run.
- Never upload, push or edit the PR without the user saying yes.

## plan.json

`scripts/plan.ts` holds the same rules: every key, and what each key and step takes. `pr-screenshots check` checks the plan against them, and so do `shoot` and `record`. APP.md lists any keys this app adds.

| Key | Meaning |
| --- | --- |
| `shots[].id` | lowercase-hyphen slug, unique; file names are `NN-<id>-<side>.png` |
| `shots[].title`, `caption` | heading and sentence in the PR (English, Markdown allowed) |
| `shots[].path`, `steps` | page to open, then the steps that reach the state. Ids (UUIDs) aren't known when you write the plan: open a list and click the row |
| `shots[].full_page` | also a full-page shot (`-full-`), for changes below the fold. When a panel scrolls on its own, such as a main panel beside a fixed sidebar, the window grows until that panel has nothing left to scroll |
| `shots[].element` | also a close-up of that selector (`-element-`) |
| `shots[].hide` | selectors hidden on both sides, such as a time that changes on every load; their space stays empty, so pick text at the end of a line |
| `shots[].reset` | fresh data for both sides first (restarts both servers, ~15 s); use after a shot that changed data |
| `shots[].new` | skip the before side; a failing step there counts as new anyway |
| `shots[].device` | `desktop` (1920×1200, the default) or `phone` (390×844 at 2×, with touch, so `pointer: coarse` applies); use `phone` for changes that only show on a phone |
| `video.title`, `caption`, `path`, `steps`, `device` | the take, on the after side; `device` as for shots |

Steps are one-key objects:

- a selector: `click`, `check`, `hover`, `scroll_to`, `wait_for`;
- `[selector, text]`: `fill`, `type` (clears the field first), `select`;
- `press`: a key, or `[selector, key]`; `goto`: a path; `wait_for_text`: text; `pause`: ms; `caption`: text (video only); `js`: an expression.

Selectors are Playwright's, and a step takes the first visible match. Prefer the `id`s from the templates. To pick a row by its exact text, use `:text-is`, as `:has-text` also matches longer text; APP.md has examples. After each step the runner waits for LiveView to connect and finish navigating (or a client-rendered app to draw in `#app`), for an input's `phx-debounce` to pass, for every request in flight (such as Inertia visits and RPC calls) to finish, for loading classes and `aria-busy="true"` placeholders to clear, for the loading bar to go, for fonts and images to load (a `loading="lazy"` image away from the screen doesn't count), and for finite animations to end (spinners are ignored). Shots ask the page for reduced motion (`prefers-reduced-motion: reduce`), so a chart still growing or a fade still running can't make the sides differ; the video keeps the motion. It accepts `data-confirm` dialogs, which never show in shots or the video. Before a shot it moves the mouse to the top-left corner, so a hover left from the last click doesn't show; end the steps with `hover` to keep one. On video it also glides the cursor, types one key at a time and pauses after each action.

## Common mistakes

- **An element that a patch adds isn't there yet:** add `wait_for` on it before the screenshot.
- **Shot 3 looks wrong after shot 2 changed data:** set `"reset": true` on shot 3.
- **A pair always comes out changed because of a time or a count of ms:** add its selector to `hide`.
- **A page shows a loading placeholder in the shot:** give the placeholder `aria-busy="true"` in the app, so the runner waits for it.
- **`pr-screenshots stage up` says a run is already up:** this branch's run is still up; `pr-screenshots stage status`, then `pr-screenshots stage down`.
- **The video is too short:** add steps that show the flow around the change, not longer pauses.
