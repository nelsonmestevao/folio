// Records the plan's video on the after server, on fresh data: H.264 at the device's
// size, with a visible cursor and captions, 60 to 120 seconds and under GitHub's 10 MB.

import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { devNull } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { CDPSession, Page } from "playwright-core";
import { baseUrl, currentRun, Exit, exec, type Manifest, readJson, SCRIPTS_DIR, say, servers, writeJson } from "./common.ts";
import { launch, openPage, Runner, settle } from "./page.ts";
import { DEVICES, loadPlan } from "./plan.ts";
import { reset } from "./stage.ts";

export const usage = `Usage: pr-screenshots record [--keep-frames]

Options:
  --keep-frames   Keep the screencast's frames in .stage/frames after encoding.`;

const [MIN_SECONDS, MAX_SECONDS] = [60, 120];
const MAX_BYTES = 9_500_000;
const FPS = 30;

/** Frames from Chrome's DevTools screencast, each saved with the time it was painted. */
class Screencast {
  frames: { at: number; file: string }[] = [];
  chapters: { at: number; caption: string }[] = [];
  ended = 0;
  cdp!: CDPSession;

  constructor(readonly folder: string) {}

  /** Starts it at size, in device pixels, so a phone take stays sharp. */
  async start(page: Page, size: { width: number; height: number }) {
    this.cdp = await page.context().newCDPSession(page);
    this.cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
      const file = join(this.folder, `${String(this.frames.length).padStart(6, "0")}.jpg`);
      writeFileSync(file, Buffer.from(data, "base64"));
      this.frames.push({ at: metadata.timestamp!, file });
      this.cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    });
    const options = { format: "jpeg", quality: 95, everyNthFrame: 1, maxWidth: size.width, maxHeight: size.height } as const;
    await this.cdp.send("Page.startScreencast", options);
  }

  chapter = (caption: string) => this.chapters.push({ at: Date.now() / 1000, caption });

  async stop() {
    await this.cdp.send("Page.stopScreencast");
    this.ended = Date.now() / 1000;
  }

  get seconds() {
    return this.ended - this.frames[0].at;
  }

  /** For ffmpeg's concat demuxer: each frame shows until the next one was painted. */
  writeList(path: string) {
    const times = [...this.frames.map((frame) => frame.at), this.ended];
    const lines = this.frames.flatMap(({ at, file }, i) => {
      return [`file '${file}'`, `duration ${Math.max(times[i + 1] - at, 0.001).toFixed(6)}`];
    });
    // The last frame again: without it, ffmpeg drops the last duration
    writeFileSync(path, ["ffconcat version 1.0", ...lines, `file '${this.frames.at(-1)!.file}'`, ""].join("\n"));
  }
}

/** Encodes at a quality, or with two passes at a bitrate when that came out too big. */
function encode(list: string, file: string, passlog: string, bitrate?: number) {
  const input = ["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list];
  const codec = ["-vf", `fps=${FPS},format=yuv420p`, "-c:v", "libx264", "-preset", "slow"];
  if (!bitrate) return exec([...input, ...codec, "-crf", "21", "-movflags", "+faststart", file]);
  const rate = ["-b:v", `${bitrate}k`, "-passlogfile", passlog];
  exec([...input, ...codec, ...rate, "-pass", "1", "-f", "mp4", devNull]);
  exec([...input, ...codec, ...rate, "-pass", "2", "-movflags", "+faststart", file]);
}

const duration = (file: string) =>
  Number(JSON.parse(exec(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", file])).format.duration);

export async function main(argv: string[]) {
  const { values } = parseArgs({ args: argv, options: { "keep-frames": { type: "boolean" } } });
  const run = currentRun();
  const plan = loadPlan(run.out);
  const video = plan.video;
  if (!video) throw new Exit("plan.json has no video.");
  const url = baseUrl(servers(run.out), "after");

  say("blue", "Fresh data for the take: restarting the after server on a new copy");
  await reset(run, ["after"]);
  const work = join(run.out, ".stage");
  const frames = join(work, "frames");
  rmSync(frames, { recursive: true, force: true });
  mkdirSync(frames, { recursive: true });

  const screencast = new Screencast(frames);
  const browser = await launch();
  try {
    const page = await openPage(browser, url, plan, { device: video.device, timeout: 10_000, video: true });
    await page.context().addInitScript({ path: join(SCRIPTS_DIR, "overlay.js") });
    await page.goto(url + video.path);
    await settle(page);

    const { viewport, deviceScaleFactor } = DEVICES[video.device ?? "desktop"];
    await screencast.start(page, { width: viewport.width * deviceScaleFactor, height: viewport.height * deviceScaleFactor });
    await page.waitForTimeout(1_200);
    try {
      await new Runner(page, url, true, screencast.chapter).run(video.steps);
    } catch (error) {
      const failed = join(run.out, "logs", "video-failed.png");
      await page.screenshot({ path: failed }).catch(() => {});
      throw new Exit(`The video stopped at ${(error as Error).message}\nThe page as it was: ${failed}`);
    }
    await page.evaluate(() => (globalThis as any).__prshots?.caption(""));
    await page.waitForTimeout(2_000);
    await screencast.stop();
  } finally {
    await browser.close();
  }

  if (!screencast.frames.length) throw new Exit("The screencast sent no frames.");
  // The take's length is known before encoding: stop early when it's out of bounds
  const taken = screencast.seconds;
  if (taken < MIN_SECONDS || taken > MAX_SECONDS) {
    if (!values["keep-frames"]) rmSync(frames, { recursive: true, force: true });
    throw new Exit(`The take ran ${taken.toFixed(0)} s. It must run ${MIN_SECONDS}-${MAX_SECONDS} s: change the steps or pauses.`, 2);
  }

  say("blue", `Encoding ${screencast.frames.length} frames`);
  const list = join(work, "frames.txt");
  screencast.writeList(list);
  const file = join(run.out, "video.mp4");
  encode(list, file, join(work, "x264"));
  const seconds = duration(file);
  if (statSync(file).size > MAX_BYTES) {
    const bitrate = Math.floor((MAX_BYTES * 8 * 0.92) / seconds / 1000);
    say("blue", `${(statSync(file).size / 1e6).toFixed(1)} MB is over the limit: two passes at ${bitrate} kb/s`);
    encode(list, file, join(work, "x264"), bitrate);
  }
  if (!values["keep-frames"]) rmSync(frames, { recursive: true, force: true });

  const tenths = (value: number) => Math.round(value * 10) / 10;
  const started = screencast.frames[0].at;
  const chapters = screencast.chapters.map(({ at, caption }) => ({ at: tenths(Math.max(at - started, 0)), caption }));
  const stills = writeStills(file, seconds, chapters, join(run.out, "chapters"));
  const { size } = statSync(file);
  const manifestPath = join(run.out, "manifest.json");
  writeJson(manifestPath, {
    ...readJson<Manifest>(manifestPath),
    video: {
      file: "video.mp4",
      title: video.title,
      caption: video.caption ?? null,
      seconds: tenths(seconds),
      bytes: size,
      chapters,
    },
  } satisfies Manifest);
  say("green", `${file}: ${seconds.toFixed(0)} s, ${(size / 1e6).toFixed(1)} MB`);
  console.log(`A still of each chapter, to check the take:\n${stills.join("\n")}`);
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/**
 * One still of the video per chapter, a second after its caption comes up, or one every
 * 15 s without chapters. Returns a line for each: its time, caption and file.
 */
function writeStills(video: string, seconds: number, chapters: { at: number; caption: string }[], folder: string) {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const points = chapters.length
    ? chapters
    : Array.from({ length: Math.ceil(seconds / 15) }, (_, i) => ({ at: i * 15, caption: "" }));
  return points.map(({ at, caption }, i) => {
    const still = join(folder, `${String(i + 1).padStart(2, "0")}.png`);
    const time = Math.min(at + 1, Math.max(seconds - 0.2, 0));
    exec(["ffmpeg", "-y", "-loglevel", "error", "-ss", String(time), "-i", video, "-frames:v", "1", still]);
    return `  ${clock(at)}${caption ? ` ${caption}` : ""}: ${still}`;
  });
}
