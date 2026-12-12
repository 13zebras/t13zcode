#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- The fork nightly's publish job runs this with Node alone, before any install.

// Builds a fork nightly's release body from upstream T3 Code's release notes, for every upstream
// nightly the build added since the previous fork nightly. See fork/FORK.md, "Release notes".
// It reads release lists fetched by nightlyBuild.ts or .github/workflows/fork-nightly.yml and makes no network call.

import * as NodeFS from "node:fs";
import * as NodeUtil from "node:util";

const UPSTREAM_RELEASES_URL = "https://github.com/pingdotgg/t3code/releases/tag/";
const NIGHTLY_TAG = /^v\d+\.\d+\.\d+-nightly\.(\d{8})\.(\d+)$/;
// The same marker apps/desktop/src/updates/releaseNotes.ts cuts the body at.
const SUMMARY_END = /<details>\s*<summary>\s*Full changelog\s*<\/summary>/i;
const BASED_ON = /Based on upstream T3 Code nightly (v\d+\.\d+\.\d+-nightly\.\d{8}\.\d+)/g;
// GitHub refuses a release body over 125,000 characters.
const MAX_BODY_LENGTH = 100_000;

interface Release {
  readonly tag: string;
  readonly body: string;
}

/** Published releases with a nightly tag, newest first; anything malformed is left out. */
function nightlyReleases(releases: unknown): Release[] {
  if (!Array.isArray(releases)) return [];
  const result: Release[] = [];
  for (const release of releases) {
    if (typeof release !== "object" || release === null) continue;
    const { tag_name: tag, body, draft } = release as Record<string, unknown>;
    if (draft === true || typeof tag !== "string" || !NIGHTLY_TAG.test(tag)) continue;
    result.push({ tag, body: typeof body === "string" ? body : "" });
  }
  return result.toSorted((a, b) => compareNightlyTags(b.tag, a.tag));
}

/** Orders nightly tags by build day, then run number. */
export function compareNightlyTags(a: string, b: string): number {
  const [, dayA = "", runA = "0"] = NIGHTLY_TAG.exec(a) ?? [];
  const [, dayB = "", runB = "0"] = NIGHTLY_TAG.exec(b) ?? [];
  return dayA === dayB ? Number(runA) - Number(runB) : dayA < dayB ? -1 : 1;
}

/** The upstream nightly named in the newest fork nightly before this build. */
function previousUpstreamNightly(forkReleases: unknown, currentTag: string): string | undefined {
  const previous = nightlyReleases(forkReleases).find(
    (release) => compareNightlyTags(release.tag, currentTag) < 0,
  );
  // The build line closes the body, so its mention is the last one.
  return previous ? [...previous.body.matchAll(BASED_ON)].at(-1)?.[1] : undefined;
}

type MoreKind = "fix" | "perf" | "other";

interface UpstreamSummary {
  readonly tag: string;
  readonly stats: string;
  readonly changes: number | undefined;
  readonly highlights: ReadonlyArray<string>;
  readonly more: number;
  readonly moreKinds: ReadonlySet<MoreKind>;
}

function moreKinds(text: string): Set<MoreKind> {
  const kinds = new Set<MoreKind>();
  if (/bug fix/i.test(text)) kinds.add("fix");
  if (/performance improvement/i.test(text)) kinds.add("perf");
  if (kinds.size === 0) kinds.add("other");
  return kinds;
}

/**
 * Reads the summary scripts/generate-release-notes.ts writes above its <details> block. Returns
 * undefined for a body without one, such as GitHub's plain "What's Changed" list.
 */
function readUpstreamSummary(release: Release): UpstreamSummary | undefined {
  const end = release.body.search(SUMMARY_END);
  if (end < 0) return undefined;
  let stats: string | undefined;
  let more = 0;
  let kinds = new Set<MoreKind>();
  const highlights: string[] = [];
  for (const rawLine of release.body.slice(0, end).split("\n")) {
    const line = rawLine.trim();
    const header = /^\*\*v\S+\*\* · (.+)$/.exec(line);
    const plus = /^### Plus (\d+) more (.+?)\.?$/.exec(line);
    const countOnly = /^\*\*(\d+) (.+?)\.\*\*$/.exec(line);
    if (header && stats === undefined) stats = header[1]!.trim();
    else if (/^- \S/.test(line)) highlights.push(line);
    else if (plus ?? countOnly) {
      const [, count = "0", kind = ""] = (plus ?? countOnly)!;
      more = Number(count);
      kinds = moreKinds(kind);
    }
  }
  if (stats === undefined) return undefined;
  const changes = /^(\d+) changes?\b/.exec(stats)?.[1];
  return {
    tag: release.tag,
    stats,
    changes: changes === undefined ? undefined : Number(changes),
    highlights,
    more,
    moreKinds: kinds,
  };
}

function describeMore(count: number, kinds: ReadonlySet<MoreKind>): string {
  const fix = kinds.has("fix");
  const perf = kinds.has("perf");
  if (kinds.has("other") || (!fix && !perf)) return count === 1 ? "change" : "changes";
  if (fix && perf) return "bug fixes and performance improvements";
  if (fix) return count === 1 ? "bug fix" : "bug fixes";
  return count === 1 ? "performance improvement" : "performance improvements";
}

/** Copied text must not mention upstream's contributors from the fork's releases. */
const WORD_JOINER = String.fromCodePoint(0x2060);
const quietMentions = (text: string) => text.replace(/@(?=[\w-])/g, `@${WORD_JOINER}`);

export interface ReleaseBodyInput {
  /** This build's version, without the leading `v`. */
  readonly version: string;
  readonly tag: string;
  /** The upstream nightly `main` sits on, or "" when unknown. */
  readonly upstreamNightly: string;
  /** Today's one-line body; it ends every body and is the whole body when there are no notes. */
  readonly buildLine: string;
  readonly upstreamReleases: unknown;
  readonly forkReleases: unknown;
}

export function releaseBody(input: ReleaseBodyInput): string {
  const fallback = `${input.buildLine}\n`;
  if (!NIGHTLY_TAG.test(input.upstreamNightly)) return fallback;
  const after = previousUpstreamNightly(input.forkReleases, input.tag);
  const inRange = nightlyReleases(input.upstreamReleases).filter((release) =>
    after === undefined
      ? release.tag === input.upstreamNightly
      : compareNightlyTags(release.tag, after) > 0 &&
        compareNightlyTags(release.tag, input.upstreamNightly) <= 0,
  );
  const summaries = inRange.flatMap((release) => readUpstreamSummary(release) ?? []);
  if (summaries.length === 0) return fallback;

  const highlights = summaries.flatMap((summary) => summary.highlights.map(quietMentions));
  const more = summaries.reduce((total, summary) => total + summary.more, 0);
  const kinds = new Set(summaries.flatMap((summary) => [...summary.moreKinds]));
  const changes = summaries.map((summary) => summary.changes);
  const stats =
    summaries.length === 1
      ? summaries[0]!.stats
      : changes.every((count) => count !== undefined)
        ? `${changes.reduce((total, count) => total + count, 0)} changes in ${summaries.length} T3 Code nightlies`
        : `${summaries.length} T3 Code nightlies`;
  const footer =
    more === 0
      ? ""
      : highlights.length > 0
        ? `### Plus ${more} more ${describeMore(more, kinds)}.`
        : `**${more} ${describeMore(more, kinds)}.**`;
  const statsByTag = new Map(summaries.map((summary) => [summary.tag, summary.stats]));
  const links = inRange.map((release) => {
    const releaseStats = statsByTag.get(release.tag);
    return `- [${release.tag}](${UPSTREAM_RELEASES_URL}${release.tag})${releaseStats ? ` · ${releaseStats}` : ""}`;
  });
  // The update dialog reads only what comes before <details>, so the build line goes after it.
  const body = [
    `**v${input.version.replace(/^v/, "")}** · ${stats}`,
    highlights.join("\n"),
    footer,
    `<details>\n<summary>Full changelog</summary>\n\nRelease notes of the upstream T3 Code nightlies in this build:\n\n${links.join("\n")}\n\n</details>`,
    input.buildLine,
  ]
    .filter(Boolean)
    .join("\n\n");
  return body.length > MAX_BODY_LENGTH ? fallback : `${body}\n`;
}

function main(argv: ReadonlyArray<string>): number {
  const { values } = NodeUtil.parseArgs({
    args: [...argv],
    options: {
      version: { type: "string" },
      tag: { type: "string" },
      "upstream-nightly": { type: "string", default: "" },
      "build-line": { type: "string" },
      "upstream-releases": { type: "string" },
      "fork-releases": { type: "string" },
    },
  });
  const { version, tag } = values;
  const buildLine = values["build-line"];
  const upstreamPath = values["upstream-releases"];
  const forkPath = values["fork-releases"];
  if (!version || !tag || !buildLine || !upstreamPath || !forkPath) {
    throw new Error(
      "Usage: upstreamReleaseNotes.ts --version <v> --tag <tag> --upstream-nightly <tag> --build-line <text> --upstream-releases <json file> --fork-releases <json file>",
    );
  }
  const readJson = (path: string): unknown => JSON.parse(NodeFS.readFileSync(path, "utf8"));
  process.stdout.write(
    releaseBody({
      version,
      tag,
      upstreamNightly: values["upstream-nightly"],
      buildLine,
      upstreamReleases: readJson(upstreamPath),
      forkReleases: readJson(forkPath),
    }),
  );
  return 0;
}

if (import.meta.main) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (cause) {
    console.error(cause instanceof Error ? cause.message : String(cause));
    process.exitCode = 1;
  }
}
