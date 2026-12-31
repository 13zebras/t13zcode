#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/extends-native-error, effecttsgo/global-date -- A build step the nightly agent runs; plain Node keeps every command in plain sight.

// Builds, signs, notarises and checks t13z Code on this Mac from a clean checkout of `main`, then
// publishes it as the next nightly and points the update feed at it. See fork/FORK.md, "Nightly build".

import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

import { forkIdentity } from "@t3tools/shared/fork/identity";
import { releaseBody } from "./upstreamReleaseNotes.ts";

const require = NodeModule.createRequire(import.meta.url);
const { prereleaseVersion } = require("../../.github/scripts/release-version.cjs") as {
  prereleaseVersion: (input: {
    readonly channel: "nightly" | "preview";
    readonly desktopVersion: string;
    readonly date: string;
    readonly runNumber: number;
    readonly sha: string;
  }) => { readonly version: string; readonly tag: string };
};

/** 0: built (and published). 20: refused, with the reason printed. 1: the script itself failed. */
const EXIT = { ok: 0, stop: 20, error: 1 } as const;

/** The notarytool keychain profile the build notarises with (fork/FORK.md, "Signed builds"). */
export const NOTARY_PROFILE = "t13zcode-notary";
/**
 * The file-based login keychain, which stays unlocked overnight (`no-timeout`), unlike macOS's
 * Data Protection keychain (Local Items / iCloud Keychain) that locks with the screen.
 */
export const NOTARY_KEYCHAIN = NodePath.join(
  NodeOS.homedir(),
  "Library",
  "Keychains",
  "login.keychain-db",
);
const REPO = forkIdentity.updateRepository;
const UPSTREAM_NIGHTLY = /^v\d+\.\d+\.\d+-nightly\.\d{8}\.\d+$/;
const GENERATED_FILE = "apps/desktop/src/preview/AnnotationStyles.generated.ts";

class Stop extends Error {}

/**
 * The run number for a nightly built at `now`: past every number its UTC day's releases use, and
 * at least the minute of that day, so a rebuild after a deleted release still sorts newer.
 */
export function nextRunNumber(tags: ReadonlyArray<string>, now: Date): number {
  const date = utcDate(now);
  let highest = 0;
  for (const tag of tags) {
    const match = /-nightly\.(\d{8})\.(\d+)$/.exec(tag);
    if (match?.[1] === date) highest = Math.max(highest, Number(match[2]));
  }
  return Math.max(highest + 1, now.getUTCHours() * 60 + now.getUTCMinutes() + 1);
}

interface RunOptions {
  readonly cwd: string;
  readonly env?: NodeJS.ProcessEnv;
  /** Stream output to this process instead of capturing it. */
  readonly inherit?: boolean;
  readonly timeoutMs?: number;
}

function run(command: string, args: ReadonlyArray<string>, options: RunOptions) {
  const result = NodeChildProcess.spawnSync(command, args, {
    cwd: options.cwd,
    env: options.env ?? process.env,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: options.inherit ? "inherit" : "pipe",
    ...(options.timeoutMs === undefined ? {} : { timeout: options.timeoutMs }),
  });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? String(result.error ?? ""),
  };
}

function must(command: string, args: ReadonlyArray<string>, options: RunOptions): string {
  const result = run(command, args, options);
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} exited with ${result.status}: ${result.stderr.trim()}`,
    );
  }
  return result.stdout.trim();
}

/** Waits before each retry of the notary check: a locked keychain or a slow Apple often clears. */
const NOTARY_RETRY_WAITS_MS = [60_000, 5 * 60_000];

export function notaryHistoryArgs(profile: string, keychain?: string): ReadonlyArray<string> {
  return [
    "notarytool",
    "history",
    "--keychain-profile",
    profile,
    ...(keychain ? ["--keychain", keychain] : []),
  ];
}

export function resolveNotaryKeychain(
  probe: (args: ReadonlyArray<string>) => {
    readonly status: number;
    readonly stdout: string;
    readonly stderr: string;
  },
  options: {
    readonly profile?: string;
    readonly keychain?: string;
    readonly retryWaitsMs?: ReadonlyArray<number>;
    readonly sleep?: (waitMs: number) => void;
    readonly log?: (message: string) => void;
  } = {},
): string | undefined {
  const profile = options.profile ?? NOTARY_PROFILE;
  const keychain = options.keychain ?? NOTARY_KEYCHAIN;
  const retryWaitsMs = options.retryWaitsMs ?? NOTARY_RETRY_WAITS_MS;
  const sleep =
    options.sleep ??
    ((waitMs: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs));
  const log = options.log ?? ((message: string) => console.log(message));

  const primaryArgs = notaryHistoryArgs(profile, keychain);
  const fallbackArgs = notaryHistoryArgs(profile);
  let lastArgs = primaryArgs;
  let output = "";

  for (let attempt = 0; attempt <= retryWaitsMs.length; attempt++) {
    if (attempt > 0) {
      const waitMs = retryWaitsMs[attempt - 1] ?? 0;
      log(`notarytool check failed; retrying in ${waitMs / 60_000} min.`);
      sleep(waitMs);
    }
    const primary = probe(primaryArgs);
    if (primary.status === 0) return keychain;
    lastArgs = primaryArgs;
    output = `${primary.stderr}\n${primary.stdout}`.trim().split("\n").slice(-10).join("\n");

    // Fall back to the default Data Protection keychain if the profile is not yet in login.keychain-db.
    if (output.includes("No Keychain password item found")) {
      const fallback = probe(fallbackArgs);
      if (fallback.status === 0) return undefined;
      lastArgs = fallbackArgs;
      output = `${fallback.stderr}\n${fallback.stdout}`.trim().split("\n").slice(-10).join("\n");
    }
  }
  throw new Stop(
    `xcrun ${lastArgs.join(" ")} failed ${retryWaitsMs.length + 1} times. Its last output:\n${output || "(none)"}\nIf the profile is missing, store it once in the login keychain with: xcrun notarytool store-credentials ${profile} --keychain ${keychain} --key <AuthKey .p8 path> --key-id <Key ID> --issuer <Issuer ID>`,
  );
}

function checkNotaryProfile(repo: string): string | undefined {
  return resolveNotaryKeychain((args) => run("xcrun", args, { cwd: repo, timeoutMs: 2 * 60_000 }));
}

function utcDate(now: Date): string {
  return now.toISOString().slice(0, 10).replaceAll("-", "");
}

function main(argv: ReadonlyArray<string>): number {
  const { values } = NodeUtil.parseArgs({
    args: [...argv],
    options: {
      repo: { type: "string", default: process.cwd() },
      "no-publish": { type: "boolean", default: false },
    },
  });
  const repo = NodePath.resolve(values.repo);
  const publish = !values["no-publish"];
  const git = (...args: string[]) => must("git", args, { cwd: repo });
  const gh = (...args: string[]) => must("gh", [...args, "--repo", REPO], { cwd: repo });
  // Reads that should answer in seconds; a hung one must not stall an unattended night.
  const ghRead = (...args: string[]) => must("gh", args, { cwd: repo, timeoutMs: 60_000 });

  // 1. Only a clean, installed checkout of the commit that is on main here and on GitHub.
  if (git("status", "--porcelain") !== "") {
    throw new Stop(`${repo} has uncommitted or untracked files.`);
  }
  const head = git("rev-parse", "HEAD");
  const main = git("rev-parse", "refs/heads/main");
  const remoteMain = git("rev-parse", "refs/remotes/origin/main");
  if (head !== main || main !== remoteMain) {
    throw new Stop(
      `HEAD (${head}) must equal main (${main}) and origin/main (${remoteMain}). Push main first.`,
    );
  }
  const bin = NodePath.join(repo, "node_modules", ".bin");
  if (!NodeFS.existsSync(NodePath.join(bin, "vp"))) {
    throw new Stop(`${repo} has no node_modules. Run vp i there first.`);
  }
  // The desktop build rewrites this tracked file; upstream sometimes leaves it stale. Commit the
  // fresh copy first, so the build leaves the checkout clean and the release is main's tip.
  must("node", ["apps/desktop/scripts/build-preview-annotation-css.mjs"], { cwd: repo });
  if (git("status", "--porcelain") !== "") {
    git("add", "--", GENERATED_FILE);
    if (git("status", "--porcelain") !== `M  ${GENERATED_FILE}`) {
      throw new Stop(`Regenerating ${GENERATED_FILE} changed other files:\n${git("status")}`);
    }
    must(
      "git",
      ["commit", "-m", "chore(fork): regenerate preview annotation styles", "--", GENERATED_FILE],
      { cwd: repo, inherit: true },
    );
    git("push", "origin", "main");
    console.log(`Committed and pushed a regenerated ${GENERATED_FILE}.`);
  }
  const sha = git("rev-parse", "HEAD");
  const notaryKeychain = checkNotaryProfile(repo);

  // 2. The version: upstream's resolver, with a run number that sorts after today's releases.
  const tags = ghRead(
    "release",
    "list",
    "--repo",
    REPO,
    "--limit",
    "100",
    "--json",
    "tagName",
    "--jq",
    ".[].tagName",
  )
    .split("\n")
    .filter(Boolean);
  const now = new Date();
  const desktopPackage = JSON.parse(
    NodeFS.readFileSync(NodePath.join(repo, "apps/desktop/package.json"), "utf8"),
  ) as { readonly version: string };
  const { version, tag } = prereleaseVersion({
    channel: "nightly",
    desktopVersion: desktopPackage.version,
    date: now.toISOString(),
    runNumber: nextRunNumber(tags, now),
    sha,
  });
  const shortSha = sha.slice(0, 12);
  console.log(`Building ${tag} from ${sha}`);

  // 3. Build, sign and notarise. The build runs dependency scripts, so it gets no token, and it
  // notarises through the keychain profile, never through key files.
  const release = NodePath.join(repo, "release");
  NodeFS.rmSync(release, { recursive: true, force: true });
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    // build-desktop-artifact.ts starts `vp` by name; outside `vp run` it is not on PATH.
    PATH: `${bin}${NodePath.delimiter}${process.env.PATH ?? ""}`,
    GITHUB_REPOSITORY: REPO,
    APPLE_KEYCHAIN_PROFILE: NOTARY_PROFILE,
    ...(notaryKeychain ? { APPLE_KEYCHAIN: notaryKeychain } : {}),
  };
  for (const name of [
    "CSC_LINK",
    "CSC_KEY_PASSWORD",
    "APPLE_API_KEY",
    "APPLE_API_KEY_ID",
    "APPLE_API_ISSUER",
    "GH_TOKEN",
    "GITHUB_TOKEN",
  ]) {
    delete env[name];
  }
  must(
    "node",
    [
      "scripts/build-desktop-artifact.ts",
      "--platform",
      "mac",
      "--target",
      "dmg",
      "--arch",
      "arm64",
      "--build-version",
      version,
      "--signed",
    ],
    { cwd: repo, env, inherit: true },
  );

  // 4. Check the files that get published, without opening the app.
  const files = NodeFS.readdirSync(release);
  const pick = (suffix: string) => files.filter((name) => name.endsWith(suffix));
  const [dmg, ...extraDmgs] = pick(".dmg");
  const [zip, ...extraZips] = pick(".zip");
  if (!dmg || !zip || extraDmgs.length > 0 || extraZips.length > 0) {
    throw new Error(`Expected one .dmg and one .zip in release/, found: ${files.join(", ")}`);
  }
  const manifest = NodeFS.readFileSync(NodePath.join(release, "nightly-mac.yml"), "utf8");
  if (!manifest.split("\n").includes(`version: ${version}`)) {
    throw new Error(`release/nightly-mac.yml does not name version ${version}.`);
  }
  const unpacked = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t13z-nightly-"));
  try {
    must("ditto", ["-x", "-k", NodePath.join(release, zip), unpacked], { cwd: repo });
    const app = NodePath.join(unpacked, `${forkIdentity.appName}.app`);
    must("codesign", ["--verify", "--deep", "--strict", app], { cwd: repo });
    must("spctl", ["--assess", "--type", "execute", app], { cwd: repo });
    must("xcrun", ["stapler", "validate", app], { cwd: repo });
  } finally {
    NodeFS.rmSync(unpacked, { recursive: true, force: true });
  }
  const assets = [dmg, zip, ...pick(".blockmap"), "nightly-mac.yml"].map((name) =>
    NodePath.join(release, name),
  );
  if (!publish) {
    console.log(`Built and checked ${tag}; not published (--no-publish). Files in ${release}`);
    return EXIT.ok;
  }

  // 5. Release notes: upstream's notes for every upstream nightly this build added, else one line.
  const upstreamNightly =
    git(
      "log",
      "--first-parent",
      "-1",
      "--grep=^Upstream-Nightly: ",
      "--format=%(trailers:key=Upstream-Nightly,valueonly)",
      "HEAD",
    )
      .split("\n")[0]
      ?.trim() ?? "";
  const upstream = UPSTREAM_NIGHTLY.test(upstreamNightly) ? upstreamNightly : "";
  let buildLine = `Nightly build of \`main\` at ${sha}.`;
  if (upstream) buildLine += ` Based on upstream T3 Code nightly ${upstream}.`;
  buildLine += " macOS Apple Silicon only.";
  let notes = `${buildLine}\n`;
  try {
    notes = releaseBody({
      version,
      tag,
      upstreamNightly: upstream,
      buildLine,
      upstreamReleases: JSON.parse(ghRead("api", "repos/pingdotgg/t3code/releases?per_page=100")),
      forkReleases: JSON.parse(ghRead("api", `repos/${REPO}/releases?per_page=30`)),
    });
  } catch (cause) {
    console.warn(
      `Upstream release notes unavailable; publishing the one-line body. ${String(cause)}`,
    );
  }
  const notesFile = NodePath.join(NodeOS.tmpdir(), `t13z-nightly-notes-${tag}.md`);
  NodeFS.writeFileSync(notesFile, notes);

  // 6. A draft first: it has no tag and the updater cannot see it until every file is attached.
  try {
    gh(
      "release",
      "create",
      tag,
      "--draft",
      "--prerelease",
      "--latest=false",
      "--target",
      sha,
      "--title",
      `${forkIdentity.appName} Nightly ${version} (${shortSha})`,
      "--notes-file",
      notesFile,
      ...assets,
    );
    gh("release", "edit", tag, "--draft=false");
  } catch (cause) {
    const draft = run(
      "gh",
      ["release", "view", tag, "--json", "isDraft", "--jq", ".isDraft", "--repo", REPO],
      {
        cwd: repo,
      },
    );
    if (draft.stdout.trim() === "true")
      run("gh", ["release", "delete", tag, "--yes", "--repo", REPO], { cwd: repo });
    throw cause;
  } finally {
    NodeFS.rmSync(notesFile, { force: true });
  }

  // 7. Point the update feed at it: the shape patches/electron-updater@6.8.9.patch reads.
  const feedDir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t13z-feed-"));
  const feedFile = NodePath.join(feedDir, "nightly.json");
  NodeFS.writeFileSync(
    feedFile,
    ghRead("api", `repos/${REPO}/releases/tags/${tag}`, "--jq", "{tag_name, name, body}"),
  );
  try {
    if (run("gh", ["release", "view", "update-feed", "--repo", REPO], { cwd: repo }).status !== 0) {
      gh(
        "release",
        "create",
        "update-feed",
        "--prerelease",
        "--latest=false",
        "--title",
        "Update feed",
        "--notes",
        "The desktop updater reads this release to find the newest nightly. Do not delete it. See fork/FORK.md.",
      );
    }
    gh("release", "upload", "update-feed", feedFile, "--clobber");
    gh("release", "edit", "update-feed", "--draft=false", "--prerelease", "--latest=false");
  } finally {
    NodeFS.rmSync(feedDir, { recursive: true, force: true });
  }
  console.log(`Published ${tag}: https://github.com/${REPO}/releases/tag/${tag}`);
  return EXIT.ok;
}

if (import.meta.main) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (cause) {
    console.error(cause instanceof Error ? cause.message : String(cause));
    process.exitCode = cause instanceof Stop ? EXIT.stop : EXIT.error;
  }
}
