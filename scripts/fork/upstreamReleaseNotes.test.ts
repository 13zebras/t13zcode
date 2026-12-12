// oxlint-disable effecttsgo/node-builtin-import -- Reads the body fixture that the desktop test also reads.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { describe, expect, it } from "@effect/vitest";

import { compareNightlyTags, releaseBody, type ReleaseBodyInput } from "./upstreamReleaseNotes.ts";

const fullChangelog = (entry: string) =>
  `<details>\n<summary>Full changelog</summary>\n\n## What's Changed\n* ${entry} by @human in https://github.com/pingdotgg/t3code/pull/1\n\n</details>\n`;

// Trimmed from pingdotgg/t3code's releases as GitHub's API returned them on 2026-11-29.
const N5452 = {
  tag_name: "v0.1.14-nightly.20261129.5452",
  draft: false,
  body:
    "**v0.1.14-nightly.20261129.5452** · 48 changes from 11 contributors\n\n" +
    "- **Smaller macOS updates.** macOS updates download faster by reusing unchanged fonts and models.\n" +
    "- **Markdown table copying.** Copying a selection across Markdown table rows now preserves every selected cell.\n\n" +
    "### Plus 46 more bug fixes and performance improvements.\n\n" +
    fullChangelog("fix(desktop): reuse unchanged fonts and models in macOS updates"),
};
const N5438 = {
  tag_name: "v0.1.14-nightly.20261129.5438",
  draft: false,
  body:
    "**v0.1.14-nightly.20261129.5438** · 95 changes from 13 contributors\n\n" +
    "- **MCP credentials.** Use environment variables for MCP server credentials without writing keys in settings.json.\n" +
    "- **Project MCP servers.** Ask agents to add or switch MCP servers for a single project.\n" +
    "- **Sidebar thread rows.** Customize the layout of thread rows in the sidebar.\n" +
    "- **GitLab CI jobs.** Agents can read GitLab CI job logs and retry jobs.\n" +
    "- **Forgejo and Gitea auto-merge.** Set pull requests to merge automatically once checks pass.\n" +
    "- **Hide machine warnings.** Dismiss a machine load warning until it clears.\n" +
    "- **Switch providers during background work.** Switch providers and send messages while the previous provider still has background work running.\n\n" +
    "### Plus 87 more bug fixes.\n\n" +
    fullChangelog("fix(web): show current Fast mode in subagent lineage"),
};
const N5425 = {
  tag_name: "v0.1.14-nightly.20261129.5425",
  draft: false,
  body:
    "**v0.1.14-nightly.20261129.5425** · 58 changes from 9 contributors\n\n" +
    "- **Select text in previews.** Select All now targets content in PDF, notebook, and PowerPoint speaker notes previews instead of the entire app.\n" +
    "- **Copy complete previews.** Select All and Copy now includes offscreen content in CSV and plain-text previews.\n\n" +
    "### Plus 53 more bug fixes.\n\n" +
    fullChangelog("fix: honor erased lines in notebook output"),
};
// Before generated summaries: GitHub's list only.
const N5413 = {
  tag_name: "v0.1.14-nightly.20261128.5413",
  draft: false,
  body:
    "## What's Changed\n" +
    "* fix(server): scheduled tasks keep their original creation source when updated by @human in https://github.com/pingdotgg/t3code/pull/45031\n\n" +
    "**Full Changelog**: https://github.com/pingdotgg/t3code/compare/v0.1.14-nightly.20261128.5400...v0.1.14-nightly.20261128.5413",
};
const UPSTREAM = [N5452, N5438, N5425, N5413];

const buildLine = (upstream: string) =>
  `Nightly build of \`main\` at 0123456789abcdef0123456789abcdef01234567. Based on upstream T3 Code nightly ${upstream}. macOS Apple Silicon only.`;

const forkNightly = (tag: string, upstream: string, draft = false) => ({
  tag_name: tag,
  draft,
  body: buildLine(upstream),
});

const VERSION = "0.1.15-nightly.20261130.7";
const input = (overrides: Partial<ReleaseBodyInput> = {}): ReleaseBodyInput => ({
  version: VERSION,
  tag: `v${VERSION}`,
  upstreamNightly: N5452.tag_name,
  buildLine: buildLine(N5452.tag_name),
  upstreamReleases: UPSTREAM,
  forkReleases: [forkNightly("v0.1.15-nightly.20261129.6", N5413.tag_name)],
  ...overrides,
});

// apps/desktop/src/fork/upstreamReleaseNotes.test.ts feeds this body to the update dialog's parser.
const THREE_NIGHTLIES_BODY = NodePath.join(import.meta.dirname, "upstreamReleaseNotes.body.txt");

const statsOf = (body: string) => /^\*\*v\S+\*\* · (.+)$/m.exec(body)?.[1];
const highlightsOf = (body: string) => body.split("\n").filter((line) => line.startsWith("- **"));
const highlightLines = (release: { readonly body: string }) => highlightsOf(release.body);

describe("upstream release notes", () => {
  it("orders nightly tags by build day, then run number", () => {
    expect(
      ["v0.1.14-nightly.20261129.10", "v0.1.14-nightly.20261128.99", "v0.1.14-nightly.20261129.9"]
        .toSorted(compareNightlyTags)
        .at(-1),
    ).toBe("v0.1.14-nightly.20261129.10");
  });

  it("carries every upstream nightly since the previous fork nightly, newest first", () => {
    const body = releaseBody(input());

    expect(body).toBe(NodeFS.readFileSync(THREE_NIGHTLIES_BODY, "utf8"));
    expect(statsOf(body)).toBe("201 changes in 3 T3 Code nightlies");
    expect(highlightsOf(body)).toEqual([
      ...highlightLines(N5452),
      ...highlightLines(N5438),
      ...highlightLines(N5425),
    ]);
    expect(body).toContain("\n### Plus 186 more bug fixes and performance improvements.\n");
    expect(body).toContain(
      `- [${N5438.tag_name}](https://github.com/pingdotgg/t3code/releases/tag/${N5438.tag_name}) · 95 changes from 13 contributors`,
    );
    expect(body).not.toContain(N5413.tag_name);
    expect(body.endsWith(`</details>\n\n${buildLine(N5452.tag_name)}\n`)).toBe(true);
  });

  it("copies upstream's summary when the build added one upstream nightly", () => {
    const body = releaseBody(
      input({ forkReleases: [forkNightly("v0.1.15-nightly.20261129.6", N5438.tag_name)] }),
    );

    expect(body.slice(0, body.indexOf("<details>"))).toBe(
      `**v${VERSION}** · ` +
        N5452.body.slice(N5452.body.indexOf("48 changes"), N5452.body.indexOf("<details>")),
    );
  });

  it("repeats nothing when the build added no upstream nightly", () => {
    const body = releaseBody(
      input({ forkReleases: [forkNightly("v0.1.15-nightly.20261129.6", N5452.tag_name)] }),
    );

    expect(body).toBe(`${buildLine(N5452.tag_name)}\n`);
  });

  it("reads the previous fork nightly by tag, skipping drafts, this build and the feed pointer", () => {
    const body = releaseBody(
      input({
        forkReleases: [
          forkNightly(`v${VERSION}`, N5452.tag_name),
          forkNightly("v0.1.15-nightly.20261130.6", N5438.tag_name, true),
          { tag_name: "update-feed", draft: false, body: buildLine(N5452.tag_name) },
          forkNightly("v0.1.15-nightly.20261128.4", N5413.tag_name),
          forkNightly("v0.1.15-nightly.20261129.5", N5425.tag_name),
        ],
      }),
    );

    expect(statsOf(body)).toBe("143 changes in 2 T3 Code nightlies");
  });

  it("takes the upstream nightly from the build line of a previous body that carries notes", () => {
    const previous = releaseBody(
      input({
        tag: "v0.1.15-nightly.20261129.6",
        upstreamNightly: N5425.tag_name,
        buildLine: buildLine(N5425.tag_name),
      }),
    );
    const body = releaseBody(
      input({
        forkReleases: [{ tag_name: "v0.1.15-nightly.20261129.6", draft: false, body: previous }],
      }),
    );

    expect(statsOf(body)).toBe("143 changes in 2 T3 Code nightlies");
  });

  it("shows only the build's own upstream nightly when no earlier fork nightly names one", () => {
    const body = releaseBody(input({ forkReleases: [] }));

    expect(statsOf(body)).toBe("48 changes from 11 contributors");
  });

  it("links an upstream nightly without a summary but takes notes only from those with one", () => {
    const body = releaseBody(
      input({
        upstreamNightly: N5425.tag_name,
        buildLine: buildLine(N5425.tag_name),
        forkReleases: [forkNightly("v0.1.15-nightly.20261128.5", "v0.1.14-nightly.20261128.5400")],
      }),
    );

    expect(statsOf(body)).toBe("58 changes from 9 contributors");
    expect(highlightsOf(body)).toEqual(highlightLines(N5425));
    expect(body).toContain("\n### Plus 53 more bug fixes.\n");
    expect(body).toContain(
      `- [${N5413.tag_name}](https://github.com/pingdotgg/t3code/releases/tag/${N5413.tag_name})\n`,
    );
  });

  it.each([
    ["no upstream nightly is known", { upstreamNightly: "" }],
    ["upstream's notes have no summary", { upstreamNightly: N5413.tag_name }],
    ["the upstream list could not be read", { upstreamReleases: { message: "Not Found" } }],
    ["the build's upstream nightly is not listed", { upstreamReleases: [] }],
  ])("keeps the one-line body when %s", (_, overrides: Partial<ReleaseBodyInput>) => {
    expect(releaseBody(input({ ...overrides, forkReleases: [] }))).toBe(
      `${buildLine(N5452.tag_name)}\n`,
    );
  });

  it("does not mention upstream's contributors from the fork's release", () => {
    const mentioning = {
      ...N5452,
      body: N5452.body.replace("fonts and models.", "fonts and models, thanks to @human."),
    };
    const body = releaseBody(input({ upstreamReleases: [mentioning], forkReleases: [] }));

    expect(body).not.toMatch(/@\w/);
    expect(body).toContain(`thanks to @${String.fromCodePoint(0x2060)}human.`);
  });

  it("states the remaining count as a paragraph when no upstream nightly has a highlight", () => {
    const fixesOnly = {
      tag_name: N5452.tag_name,
      draft: false,
      body: `**v0.1.14-nightly.20261129.5452** · 4 changes from 2 contributors\n\n**3 bug fixes.**\n\n${fullChangelog("fix: one")}`,
    };
    const body = releaseBody(input({ upstreamReleases: [fixesOnly], forkReleases: [] }));

    expect(body.slice(0, body.indexOf("<details>"))).toBe(
      `**v${VERSION}** · 4 changes from 2 contributors\n\n**3 bug fixes.**\n\n`,
    );
  });
});
