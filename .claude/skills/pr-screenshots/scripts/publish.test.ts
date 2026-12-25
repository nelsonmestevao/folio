import { describe, expect, test } from "bun:test";
import type { Manifest } from "./common.ts";
import { dropSection, newBody, uploadFiles } from "./publish.ts";

const URL = "https://github.com/user-attachments/assets/aaaa-1";

const MANIFEST: Manifest = {
  shots: [
    {
      n: 1,
      id: "archive-error",
      title: "Archive error on the repository card",
      caption: "The card says why archiving failed.",
      pairs: [{ view: "screen", before: "01-archive-error-before.png", after: "01-archive-error-after.png", status: "changed" }],
    },
    {
      n: 2,
      id: "retry-button",
      title: "Retry button",
      caption: null,
      pairs: [
        { view: "screen", before: null, after: "02-retry-button-after.png", status: "new" },
        { view: "full", before: null, after: "02-retry-button-full-after.png", status: "new" },
      ],
    },
    {
      n: 3,
      id: "groups-list",
      title: "Groups list",
      pairs: [{ view: "screen", before: "03-groups-list-before.png", after: "03-groups-list-after.png", status: "unchanged" }],
    },
  ],
  video: {
    file: "video.mp4",
    title: "Importing a statement that fails",
    caption: "From the groups list to the retry.",
    chapters: [
      { at: 1.2, caption: "Open the groups" },
      { at: 75.4, caption: "Try again" },
    ],
  },
};

const BODY = "## Summary\n\nShows why archiving failed.\n\n## Testing\n\n- `mix precommit` passes.\n";

describe("uploadFiles", () => {
  test("lists the files without unchanged pairs", () => {
    expect(uploadFiles(MANIFEST)).toEqual([
      "shots/01-archive-error-before.png",
      "shots/01-archive-error-after.png",
      "shots/02-retry-button-after.png",
      "shots/02-retry-button-full-after.png",
      "video.mp4",
    ]);
  });
});

describe("newBody", () => {
  test("keeps the text and adds the section with local paths", () => {
    const body = newBody(BODY, MANIFEST);
    expect(body.startsWith("## Summary\n\nShows why archiving failed.\n\n## Testing")).toBe(true);
    expect(body).toContain("### 1. Archive error on the repository card");
    expect(body).toContain(
      "| ![01-archive-error-before](shots/01-archive-error-before.png) | ![01-archive-error-after](shots/01-archive-error-after.png) |",
    );
    expect(body).toContain("| Screen | — (new) |");
    expect(body).toContain("| Full page | — (new) |");
    expect(body).not.toContain("03-groups-list");
    expect(body).toContain("<summary>No visible change (1)</summary>");
    expect(body).toContain("- 3. Groups list");
    expect(body).toContain("**Importing a statement that fails.** From the groups list to the retry.\n\n![](video.mp4)\n\n");
    expect(body).toContain("| 1:15 | Try again |");
  });

  test("puts the video first and folds the shots", () => {
    const body = newBody(BODY, MANIFEST);
    const section = body.slice(body.indexOf("## Screenshots"));
    expect(section.startsWith("## Screenshots\n\n**Importing a statement")).toBe(true);
    const fold = section.indexOf("<details>\n<summary>Before and after (2)</summary>\n\n### 1.");
    expect(section.indexOf("![](video.mp4)")).toBeLessThan(fold);
    expect(fold).toBeLessThan(section.indexOf("</details>\n\n<details>\n<summary>No visible change"));
  });

  test("points at every file it uploads", () => {
    const body = newBody(BODY, MANIFEST);
    for (const file of uploadFiles(MANIFEST)) expect(body).toContain(`](${file})`);
  });

  test("replaces the section of an earlier run", () => {
    const once = newBody(BODY, MANIFEST);
    expect(newBody(once, MANIFEST)).toBe(once);
    const uploaded = once.replace("](shots/01-archive-error-after.png)", `](${URL})`).replace("![](video.mp4)", URL);
    expect(newBody(uploaded, MANIFEST)).toBe(once);
  });
});

describe("newBody, published again", () => {
  test("keeps the text after the section, such as a Closes line", () => {
    const once = `${newBody(BODY, MANIFEST)}\nCloses #12\n`;
    const twice = newBody(once, MANIFEST);
    expect(twice).toBe(once);
    expect(twice.trimEnd().endsWith("Closes #12")).toBe(true);
  });

  test("replaces a section published before the markers, up to the next heading", () => {
    const old = `${BODY}\n## Screenshots\n\nold shots\n\n## Notes\n\nN\n`;
    const body = newBody(old, MANIFEST);
    expect(body).not.toContain("old shots");
    expect(body).toContain("## Notes\n\nN");
    expect(body.indexOf("<!-- pr-screenshots:start -->")).toBeGreaterThan(body.indexOf("## Notes"));
  });
});

describe("dropSection", () => {
  test("drops only the level two Screenshots section", () => {
    const body = "## Summary\n\nA\n\n## Screenshots\n\n### 1. X\n\nimg\n\n## Testing\n\nB";
    expect(dropSection(body)).toBe("## Summary\n\nA\n\n## Testing\n\nB");
  });
});
