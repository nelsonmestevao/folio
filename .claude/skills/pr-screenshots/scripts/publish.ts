// Puts the video and the shots in a Screenshots section at the end of the PR description,
// replacing the old one. The video comes first; the shots are folded in a <details> so
// they don't fill the page. It writes pr-body.md, which points at the local files; with
// --apply, gh pr edit --attach uploads each one and swaps its path for GitHub's link.

import { existsSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { parseArgs } from "node:util";
import { currentRun, Exit, exec, type Manifest, type Pair, readJson, say } from "./common.ts";

export const usage = `Usage: pr-screenshots publish [--pr=<number>] [--apply]

Options:
  --pr=<number>   The PR to update. Defaults to the current branch's PR.
  --apply         Upload the files and save the new description on GitHub.`;

const VIEW_NAMES: Record<string, string> = { screen: "Screen", full: "Full page", element: "Close-up" };
const MAX_ATTACHMENTS = 50; // per gh pr edit

type Entry = NonNullable<Manifest["shots"]>[number];

const changedPairs = (shot: Entry) => shot.pairs.filter((pair) => pair.status !== "unchanged");

/** Where a shot sits, relative to the run's folder, and so to pr-body.md. */
const shotPath = (name: string) => `shots/${name}`;
const image = (name: string) => `![${basename(name, extname(name))}](${shotPath(name)})`;
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
const details = (summary: string, body: string) => `<details>\n<summary>${summary}</summary>\n\n${body}\n\n</details>`;

/** Removes the `## <title>` section, up to the next heading of level 1 or 2. */
export function dropSection(body: string, title = "Screenshots"): string {
  let skipping = false;
  const kept = body.split(/\r?\n/).filter((line) => {
    const heading = line.match(/^(#{1,2})\s+(.*?)\s*$/);
    if (heading) skipping = heading[1] === "##" && heading[2] === title;
    return !skipping;
  });
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** A Before | After table, with a row for each view. */
function table(pairs: Pair[]): string {
  const labelled = pairs.length > 1;
  const rows = labelled ? ["| | Before | After |", "| --- | --- | --- |"] : ["| Before | After |", "| --- | --- |"];
  for (const pair of pairs) {
    const label = labelled ? `| ${VIEW_NAMES[pair.view]} ` : "";
    rows.push(`${label}| ${pair.before ? image(pair.before) : "— (new)"} | ${image(pair.after)} |`);
  }
  return rows.join("\n");
}

/** The Screenshots section: the video first, then the shots folded in a <details>. */
export function render({ shots = [], video }: Manifest): string {
  const parts: string[] = [];
  if (video) {
    parts.push(video.caption ? `**${video.title}.** ${video.caption}` : `**${video.title}.**`);
    // Alone in its paragraph, so gh turns it into a link GitHub plays inline
    parts.push(`![](${video.file})`);
    if (video.chapters?.length) {
      parts.push(["| Time | Step |", "| --- | --- |", ...video.chapters.map((c) => `| ${clock(c.at)} | ${c.caption} |`)].join("\n"));
    }
  }
  const changed = shots.filter((shot) => changedPairs(shot).length);
  const still = shots.filter((shot) => !changedPairs(shot).length);
  if (changed.length) {
    const body = changed.map((shot) =>
      [`### ${shot.n}. ${shot.title}`, ...(shot.caption ? [shot.caption] : []), table(changedPairs(shot))].join("\n\n"),
    );
    parts.push(details(`Before and after (${changed.length})`, body.join("\n\n")));
    if (still.length) {
      parts.push(details(`No visible change (${still.length})`, still.map((shot) => `- ${shot.n}. ${shot.title}`).join("\n")));
    }
  }
  return parts.length ? ["## Screenshots", ...parts].join("\n\n") : "";
}

/** The files the section points at, relative to the run's folder: the shots, then the video. */
export function uploadFiles({ shots = [], video }: Manifest): string[] {
  const files = shots.flatMap(changedPairs).flatMap((pair) => [pair.before, pair.after]);
  return [...files.filter((file) => file !== null).map(shotPath), ...(video ? [video.file] : [])];
}

// The section sits between these, so publishing again replaces it in place and keeps
// what follows it, such as a "Closes #12"
const START = "<!-- pr-screenshots:start -->";
const END = "<!-- pr-screenshots:end -->";

/** The description with the Screenshots section put in, or put in again. */
export function newBody(body: string, manifest: Manifest): string {
  const section = render(manifest);
  const marked = section ? `${START}\n${section}\n${END}` : "";
  const [start, end] = [body.indexOf(START), body.indexOf(END)];
  // A section published before the markers ends at the next heading
  const text = start >= 0 && end > start ? `${body.slice(0, start)}${marked}${body.slice(end + END.length)}` : `${dropSection(body)}\n\n${marked}`;
  return `${text.replace(/\n{3,}/g, "\n\n").trim()}\n`;
}

export async function main(argv: string[]) {
  const { values } = parseArgs({ args: argv, options: { pr: { type: "string" }, apply: { type: "boolean" } } });
  const { out } = currentRun();
  const manifest = readJson<Manifest>(join(out, "manifest.json"));
  if (!manifest) throw new Exit(`No manifest at ${out}: take the shots first.`);
  const files = uploadFiles(manifest);
  const missing = files.filter((file) => !existsSync(join(out, file)));
  if (missing.length) throw new Exit(`Missing in ${out}: ${missing.join(", ")}`);
  if (files.length > MAX_ATTACHMENTS) throw new Exit(`${files.length} files, but gh uploads at most ${MAX_ATTACHMENTS}: drop some views.`);

  const pr = JSON.parse(exec(["gh", "pr", "view", ...(values.pr ? [values.pr] : []), "--json", "number,url,body"]));
  const bodyFile = join(out, "pr-body.md");
  writeFileSync(bodyFile, newBody(pr.body, manifest));
  say("green", `Wrote ${bodyFile}`);
  if (!values.apply) return say("yellow", `Not saved on GitHub: run again with --apply to upload ${files.length} files.`);

  try {
    exec(["gh", "pr", "edit", String(pr.number), "--body-file", bodyFile, ...files.flatMap((file) => ["--attach", join(out, file)])]);
  } catch (error) {
    throw new Exit(`${(error as Error).message}\nPR #${pr.number}: not every file uploaded. Run again: it rebuilds the section.`);
  }
  say("green", `Updated ${pr.url}`);
}
