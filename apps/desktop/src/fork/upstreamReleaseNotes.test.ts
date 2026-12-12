// oxlint-disable effecttsgo/node-builtin-import -- Reads the body fixture scripts/fork/upstreamReleaseNotes.test.ts proves the script writes.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { describe, expect, it } from "@effect/vitest";

import { normalizeDesktopUpdateReleaseNotes } from "../updates/releaseNotes.ts";

// A fork nightly that added upstream nightlies 5425, 5438 and 5452 (fork/FORK.md, "Release notes").
const THREE_NIGHTLIES_BODY = NodeFS.readFileSync(
  NodePath.join(import.meta.dirname, "../../../../scripts/fork/upstreamReleaseNotes.body.txt"),
  "utf8",
);
const VERSION = "0.1.15-nightly.20261130.7";

describe("upstream release notes in the update dialog", () => {
  it("shows a night of three upstream nightlies as one group with every highlight", () => {
    const { releaseNotes, omittedReleaseCount } = normalizeDesktopUpdateReleaseNotes(
      THREE_NIGHTLIES_BODY,
      VERSION,
      "nightly",
      "2026-11-30T06:40:00.000Z",
    );

    expect(omittedReleaseCount).toBe(0);
    expect(releaseNotes).toEqual([
      {
        version: VERSION,
        releasedAt: "2026-11-30T06:40:00.000Z",
        stats: "201 changes in 3 T3 Code nightlies",
        items: [
          "**Smaller macOS updates.** macOS updates download faster by reusing unchanged fonts and models.",
          "**Markdown table copying.** Copying a selection across Markdown table rows now preserves every selected cell.",
          "**MCP credentials.** Use environment variables for MCP server credentials without writing keys in settings.json.",
          "**Project MCP servers.** Ask agents to add or switch MCP servers for a single project.",
          "**Sidebar thread rows.** Customize the layout of thread rows in the sidebar.",
          "**GitLab CI jobs.** Agents can read GitLab CI job logs and retry jobs.",
          "**Forgejo and Gitea auto-merge.** Set pull requests to merge automatically once checks pass.",
          "**Hide machine warnings.** Dismiss a machine load warning until it clears.",
          "**Switch providers during background work.** Switch providers and send messages while the previous provider still has background work running.",
          "**Select text in previews.** Select All now targets content in PDF, notebook, and PowerPoint speaker notes previews instead of the entire app.",
          "**Copy complete previews.** Select All and Copy now includes offscreen content in CSV and plain-text previews.",
        ],
        totalItems: 11,
        footer: "Plus 186 more bug fixes and performance improvements.",
      },
    ]);
  });

  it("keeps each fork nightly its own group, next to an older one-line body", () => {
    const { releaseNotes } = normalizeDesktopUpdateReleaseNotes(
      [
        { version: VERSION, note: THREE_NIGHTLIES_BODY },
        {
          version: "0.1.15-nightly.20261129.6",
          note: "Nightly build of `main` at abc. Based on upstream T3 Code nightly v0.1.14-nightly.20261128.5413. macOS Apple Silicon only.",
        },
      ],
      VERSION,
      "nightly",
    );

    expect(releaseNotes.map(({ version, stats, items }) => [version, stats, items.length])).toEqual(
      [
        [VERSION, "201 changes in 3 T3 Code nightlies", 11],
        ["0.1.15-nightly.20261129.6", undefined, 1],
      ],
    );
  });
});
