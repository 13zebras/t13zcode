#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console, effecttsgo/extends-native-error -- A git helper the nightly agent runs; plain Node keeps every git call in plain sight.

// The mechanical steps of the nightly upstream merge: `preflight`, `catalogs`, `report`, `land`.
// The judgement steps stay with the agent; see fork/FORK.md, "Keeping up with upstream".
// No package imports: the doer runs `catalogs` before its worktree has node_modules.

import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeUtil from "node:util";

/** 0: go or done. 10: nothing to do. 20: stop, with the reason printed. 1: the script itself failed. */
const EXIT = { ok: 0, nothingToDo: 10, stop: 20, error: 1 } as const;

const BRANCH_PREFIX = "upstream-nightly-";
const TRAILER = "Upstream-Nightly";

interface GitResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

class GitError extends Error {
  constructor(args: ReadonlyArray<string>, result: GitResult) {
    super(`git ${args.join(" ")} exited with ${result.status}: ${result.stderr.trim()}`);
  }
}

export function gitIn(cwd: string) {
  const run = (args: ReadonlyArray<string>): GitResult => {
    const result = NodeChildProcess.spawnSync("git", ["-c", "core.quotePath=false", ...args], {
      cwd,
      encoding: "utf8",
      maxBuffer: 1024 * 1024 * 1024,
    });
    return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
  };
  const out = (args: ReadonlyArray<string>) => {
    const result = run(args);
    if (result.status !== 0) throw new GitError(args, result);
    return result.stdout;
  };
  return {
    run,
    out,
    lines: (args: ReadonlyArray<string>) => out(args).split("\n").filter(Boolean),
    ok: (args: ReadonlyArray<string>) => run(args).status === 0,
    /** A file's text at a revision, or `null` when it does not exist there. */
    show: (rev: string, path: string) => {
      const result = run(["show", `${rev}:${path}`]);
      return result.status === 0 ? result.stdout : null;
    },
  };
}
type Git = ReturnType<typeof gitIn>;

const NIGHTLY_TAG = /^v(\d+\.\d+\.\d+)-nightly\.(\d{8})\.(\d+)$/;

interface NightlyTag {
  readonly name: string;
  /** What the tag points at: a commit, or a tag object for an annotated tag. */
  readonly object: string;
  readonly date: string;
  readonly run: number;
}

/** Nightly tags from `git ls-remote --tags --refs` output; other tags are left out. */
export function parseNightlyTags(lsRemote: string): NightlyTag[] {
  const tags: NightlyTag[] = [];
  for (const line of lsRemote.split("\n")) {
    const [object, ref] = line.trim().split(/\s+/);
    const name = ref?.replace(/^refs\/tags\//, "");
    const match = name ? NIGHTLY_TAG.exec(name) : null;
    if (!object || !name || !match) continue;
    tags.push({ name, object, date: match[2]!, run: Number(match[3]) });
  }
  return tags;
}

/** Oldest first: by date, then run number. The version and string order play no part. */
export function sortNightlyTags(tags: ReadonlyArray<NightlyTag>): NightlyTag[] {
  return [...tags].sort((a, b) => a.date.localeCompare(b.date) || a.run - b.run);
}

const branchForTag = (tag: NightlyTag) => `${BRANCH_PREFIX}${tag.date}.${tag.run}`;

interface LeftoverBranch {
  readonly branch: string;
  readonly worktree?: string;
  /** Why it is still here: not in main, a merge or edits left in its worktree, or a cleanup that did not finish. */
  readonly state: ReadonlyArray<string>;
}

interface PreflightResult {
  readonly status: "go" | "nothing-to-do" | "stop";
  readonly reason?: string;
  /** main's commit when preflight ran: the briefs' `<main>`. */
  readonly main?: string;
  readonly tag?: string;
  readonly commit?: string;
  readonly behind?: number;
  /** The upstream commit main last merged: `report --from`. */
  readonly base?: string;
  readonly branch?: string;
  /** Nothing to do only: the fork's published nightly built from main's commit, if there is one. */
  readonly nightly?: string;
  /** Commits on main that origin lacked, which preflight pushed before going on. */
  readonly pushed?: number;
  /** Earlier nights' branches: reported, never reused. */
  readonly unfinishedBranches: ReadonlyArray<LeftoverBranch>;
}

const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

/** Every `upstream-nightly-*` branch is a leftover: `land` deletes the branch it lands. */
function leftoverBranches(git: Git): LeftoverBranch[] {
  const worktrees = new Map<string, string>();
  for (const entry of git.out(["worktree", "list", "--porcelain"]).split("\n\n")) {
    const path = /^worktree (.+)$/m.exec(entry)?.[1];
    const branch = /^branch refs\/heads\/(.+)$/m.exec(entry)?.[1];
    if (path && branch) worktrees.set(branch, path);
  }
  return git
    .lines(["branch", "--format=%(refname:short)", "--list", `${BRANCH_PREFIX}*`])
    .map((line) => line.trim())
    .map((branch) => {
      const worktree = worktrees.get(branch);
      const state: string[] = [];
      if (!git.ok(["merge-base", "--is-ancestor", branch, "main"])) state.push("not in main");
      if (worktree) {
        const inside = gitIn(worktree);
        if (inside.ok(["rev-parse", "--quiet", "--verify", "MERGE_HEAD"])) {
          state.push("merge in progress in its worktree");
        }
        if (inside.run(["status", "--porcelain"]).stdout.trim()) {
          state.push("uncommitted changes in its worktree");
        }
      }
      if (state.length === 0) state.push("already in main; last night's cleanup did not finish");
      return { branch, ...(worktree ? { worktree } : {}), state };
    });
}

export function preflight(repo: string): PreflightResult {
  const git = gitIn(repo);
  if (!git.ok(["remote", "get-url", "upstream"])) {
    return { status: "stop", reason: "There is no `upstream` remote.", unfinishedBranches: [] };
  }
  const unfinishedBranches = leftoverBranches(git);
  let pushed = 0;
  const stop = (reason: string, extra: Partial<PreflightResult> = {}): PreflightResult => ({
    status: "stop",
    reason,
    ...extra,
    ...(pushed ? { pushed } : {}),
    unfinishedBranches,
  });

  // Every night, so a push that failed last night is never passed over.
  const fetchedOrigin = git.run(["fetch", "--no-tags", "--quiet", "origin", "main"]);
  if (fetchedOrigin.status !== 0) {
    return stop(`Could not fetch origin's main: ${fetchedOrigin.stderr.trim()}`);
  }
  const main = git.out(["rev-parse", "main"]).trim();
  if (main !== git.out(["rev-parse", "refs/remotes/origin/main"]).trim()) {
    const [ahead, behindOrigin] = git
      .out(["rev-list", "--left-right", "--count", "main...refs/remotes/origin/main"])
      .trim()
      .split(/\s+/);
    if (behindOrigin !== "0") {
      return stop(
        `main differs from origin/main (${ahead} unpushed, ${behindOrigin} unpulled commits). Only a main that is purely ahead is pushed.`,
        { main },
      );
    }
    // Landed or committed by hand but never pushed: push it, so no night stops on it.
    const push = git.run(["push", "--quiet", "origin", "main"]);
    if (push.status !== 0) {
      return stop(`Could not push main's ${ahead} unpushed commits: ${push.stderr.trim()}`, {
        main,
      });
    }
    pushed = Number(ahead);
  }

  const listed = git.run(["ls-remote", "--tags", "--refs", "upstream", "v*-nightly.*"]);
  if (listed.status !== 0) {
    return stop(`Could not list upstream's tags: ${listed.stderr.trim()}`, { main });
  }
  const tag = sortNightlyTags(parseNightlyTags(listed.stdout)).at(-1);
  if (!tag) return stop("Upstream has no nightly tag.", { main });
  if (!OBJECT_ID.test(tag.object)) {
    return stop(`${tag.name} points at ${JSON.stringify(tag.object)}, not an object id.`, { main });
  }
  // By object id, never by tag name: a tag in this repository would break the fork's updates.
  const fetched = git.run(["fetch", "--no-tags", "--quiet", "upstream", tag.object]);
  if (fetched.status !== 0) {
    return stop(`Could not fetch ${tag.name}: ${fetched.stderr.trim()}`, { main });
  }
  const commit = git.out(["rev-parse", `${tag.object}^{commit}`]).trim();
  const found = { main, tag: tag.name, commit };

  if (git.ok(["merge-base", "--is-ancestor", commit, "main"])) {
    // Listed, never fetched: publishing a nightly makes a lightweight tag on main's commit.
    const forkTags = git.run(["ls-remote", "--tags", "--refs", "origin", "v*-nightly.*"]);
    if (forkTags.status !== 0) {
      return stop(`Could not list origin's nightly tags: ${forkTags.stderr.trim()}`, found);
    }
    const nightly = sortNightlyTags(parseNightlyTags(forkTags.stdout)).findLast(
      (forkTag) => forkTag.object === main,
    )?.name;
    return {
      status: "nothing-to-do",
      ...found,
      behind: 0,
      ...(nightly ? { nightly } : {}),
      ...(pushed ? { pushed } : {}),
      unfinishedBranches,
    };
  }
  const current = git.run(["symbolic-ref", "--quiet", "--short", "HEAD"]).stdout.trim();
  if (current !== "main") {
    return stop(`The checkout is on ${current || "a detached HEAD"}, not main.`, found);
  }
  if (git.ok(["rev-parse", "--quiet", "--verify", "MERGE_HEAD"])) {
    return stop("A merge is already in progress in the checkout.", found);
  }
  const dirty = git.out(["status", "--porcelain"]).trim();
  if (dirty) return stop(`The checkout has uncommitted or untracked files:\n${dirty}`, found);
  const branch = branchForTag(tag);
  if (git.ok(["rev-parse", "--quiet", "--verify", `refs/heads/${branch}`])) {
    return stop(`${branch} already exists from an earlier night on the same tag.`, {
      ...found,
      branch,
    });
  }
  const behind = Number(git.out(["rev-list", "--count", `main..${commit}`]).trim());
  const base = git.out(["merge-base", "main", commit]).trim();
  return {
    status: "go",
    ...found,
    behind,
    base,
    branch,
    ...(pushed ? { pushed } : {}),
    unfinishedBranches,
  };
}

// GT catalogs: one top-level key per line at two spaces; a JSX entry's value runs over the
// lines that follow it. Blocks keep every byte of upstream's formatting.
const CATALOG_KEY = /^ {2}"([^"]+)": /;
const CATALOG_PATH = /^apps\/[^/]+\/src\/i18n\/translations\/[^/]+\.json$/;

interface CatalogBlocks {
  readonly order: string[];
  readonly blocks: Map<string, string[]>;
  readonly trailer: string[];
  readonly values: Record<string, unknown>;
}

function parseCatalog(text: string, label: string): CatalogBlocks {
  const values = JSON.parse(text) as Record<string, unknown>;
  const lines = text.split("\n");
  const order: string[] = [];
  const blocks = new Map<string, string[]>();
  if (lines[0]?.trim() === "{}") return { order, blocks, trailer: lines.slice(1), values };
  if (lines[0] !== "{") throw new Error(`${label}: does not start with "{" on its own line`);
  let current: string[] | undefined;
  let end = -1;
  for (let index = 1; index < lines.length; index++) {
    const line = lines[index]!;
    const match = CATALOG_KEY.exec(line);
    if (match) {
      current = [line];
      order.push(match[1]!);
      blocks.set(match[1]!, current);
    } else if (line === "}") {
      end = index;
      break;
    } else if (current) {
      current.push(line);
    } else {
      throw new Error(`${label}: unexpected line ${index + 1}`);
    }
  }
  if (end < 0) throw new Error(`${label}: no closing "}" line`);
  for (const block of blocks.values()) {
    block[block.length - 1] = block.at(-1)!.replace(/,$/, "");
  }
  if (
    order.length !== Object.keys(values).length ||
    order.some((key) => !Object.hasOwn(values, key))
  ) {
    throw new Error(`${label}: its lines and its JSON name different keys`);
  }
  return { order, blocks, trailer: lines.slice(end + 1), values };
}

function renderCatalog(
  order: ReadonlyArray<string>,
  blocks: Map<string, string[]>,
  trailer: string[],
) {
  if (order.length === 0) return ["{}", ...trailer].join("\n");
  const lines = ["{"];
  order.forEach((key, index) => {
    const block = [...blocks.get(key)!];
    if (index < order.length - 1) block[block.length - 1] += ",";
    lines.push(...block);
  });
  return [...lines, "}", ...trailer].join("\n");
}

const sameValue = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type CatalogMerge =
  | {
      readonly ok: true;
      readonly text: string;
      readonly added: ReadonlyArray<string>;
      readonly dropped: ReadonlyArray<string>;
      readonly changed: ReadonlyArray<string>;
    }
  | { readonly ok: false; readonly refusals: ReadonlyArray<string> };

/**
 * Upstream's catalog plus the fork's key changes (fork against base), byte for byte in upstream's
 * formatting. A key the fork added goes right after the key that precedes it in the fork's file.
 * For a language upstream added, pass the folder's `en.json` as `base` and `fork`.
 */
export function mergeCatalog(input: {
  readonly base: string;
  readonly fork: string;
  readonly upstream: string;
}): CatalogMerge {
  const base = parseCatalog(input.base, "base");
  const fork = parseCatalog(input.fork, "fork");
  const upstream = parseCatalog(input.upstream, "upstream");
  const added = fork.order.filter((key) => !Object.hasOwn(base.values, key));
  const dropped = base.order.filter((key) => !Object.hasOwn(fork.values, key));
  const changed = fork.order.filter(
    (key) => Object.hasOwn(base.values, key) && !sameValue(base.values[key], fork.values[key]),
  );
  const refusals: string[] = [];
  const blocks = new Map(upstream.blocks);
  const order = upstream.order.filter((key) => !dropped.includes(key));

  for (const key of changed) {
    if (!Object.hasOwn(upstream.values, key)) {
      refusals.push(`${key}: the fork changed its value and upstream removed it`);
    } else if (sameValue(upstream.values[key], base.values[key])) {
      blocks.set(key, fork.blocks.get(key)!);
    } else if (!sameValue(upstream.values[key], fork.values[key])) {
      refusals.push(`${key}: the fork and upstream both changed its value`);
    }
  }
  for (const key of added) {
    if (Object.hasOwn(upstream.values, key)) {
      if (!sameValue(upstream.values[key], fork.values[key])) {
        refusals.push(`${key}: the fork added it and upstream now has it with a different value`);
      }
      continue;
    }
    const position = fork.order.indexOf(key);
    const neighbour = position > 0 ? fork.order[position - 1]! : undefined;
    const at = neighbour === undefined ? 0 : order.indexOf(neighbour) + 1;
    if (neighbour !== undefined && at === 0) {
      refusals.push(`${key}: the key before it in the fork's file, ${neighbour}, is gone`);
      continue;
    }
    order.splice(at, 0, key);
    blocks.set(key, fork.blocks.get(key)!);
  }
  if (refusals.length > 0) return { ok: false, refusals };

  const text = renderCatalog(order, blocks, upstream.trailer);
  const expected = new Map<string, unknown>(
    order.map((key) => [
      key,
      Object.hasOwn(upstream.values, key) ? upstream.values[key] : fork.values[key],
    ]),
  );
  for (const key of changed) if (expected.has(key)) expected.set(key, fork.values[key]);
  const problems = verifyCatalog(text, expected);
  if (problems.length > 0) return { ok: false, refusals: problems };
  return { ok: true, text, added, dropped, changed };
}

function verifyCatalog(text: string, expected: Map<string, unknown>): string[] {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch (cause) {
    return [`the result is not valid JSON: ${String(cause)}`];
  }
  const problems: string[] = [];
  for (const [key, value] of expected) {
    if (!Object.hasOwn(parsed, key)) problems.push(`${key}: missing from the result`);
    else if (!sameValue(parsed[key], value)) problems.push(`${key}: has the wrong value`);
  }
  for (const key of Object.keys(parsed)) {
    if (!expected.has(key)) problems.push(`${key}: should not be in the result`);
  }
  return problems;
}

interface CatalogFileResult {
  readonly path: string;
  readonly status: "unchanged" | "written" | "would write" | "keys match" | "refused" | "skipped";
  readonly detail?: string;
  readonly added?: number;
  readonly dropped?: number;
}

export function catalogs(
  repo: string,
  options: { base?: string; fork?: string; upstream?: string; dryRun: boolean },
): { readonly ok: boolean; readonly files: ReadonlyArray<CatalogFileResult> } {
  const git = gitIn(repo);
  const merging = git.ok(["rev-parse", "--quiet", "--verify", "MERGE_HEAD"]);
  const upstreamRev = options.upstream ?? (merging ? "MERGE_HEAD" : undefined);
  if (!upstreamRev) throw new Error("No merge is in progress; pass --fork and --upstream.");
  const forkRev = options.fork ?? "HEAD";
  const baseRev = options.base ?? git.out(["merge-base", forkRev, upstreamRev]).trim();
  const conflicted = new Set(merging ? git.lines(["diff", "--name-only", "--diff-filter=U"]) : []);
  const paths = new Set(
    [forkRev, upstreamRev].flatMap((rev) =>
      git
        .lines(["ls-tree", "-r", "--name-only", rev, "--", "apps"])
        .filter((path) => CATALOG_PATH.test(path)),
    ),
  );

  const files: CatalogFileResult[] = [];
  for (const path of [...paths].sort()) {
    const base = git.show(baseRev, path);
    const fork = git.show(forkRev, path);
    const upstream = git.show(upstreamRev, path);
    if (upstream === null) {
      files.push(
        base === null
          ? { path, status: "skipped", detail: "the fork's own catalog" }
          : { path, status: "refused", detail: "upstream removed this catalog" },
      );
      continue;
    }
    const newLanguage = base === null && fork === null;
    if (base === null && !newLanguage) {
      files.push({
        path,
        status: "refused",
        detail: "the fork and upstream both added this catalog",
      });
      continue;
    }
    const en = NodePath.posix.join(NodePath.posix.dirname(path), "en.json");
    const changes = newLanguage
      ? { base: git.show(baseRev, en), fork: git.show(forkRev, en) }
      : { base, fork };
    if (changes.base === null || changes.fork === null) {
      files.push({ path, status: "refused", detail: "the fork deleted this catalog" });
      continue;
    }
    let result: CatalogMerge;
    try {
      result = mergeCatalog({ base: changes.base, fork: changes.fork, upstream });
    } catch (cause) {
      files.push({ path, status: "refused", detail: String(cause) });
      continue;
    }
    if (!result.ok) {
      files.push({ path, status: "refused", detail: result.refusals.join("\n") });
      continue;
    }
    const counts = { added: result.added.length, dropped: result.dropped.length };
    const file = NodePath.join(repo, path);
    const current = NodeFS.existsSync(file) ? NodeFS.readFileSync(file, "utf8") : null;
    if (current === result.text) {
      files.push({ path, status: "unchanged", ...counts });
    } else if (conflicted.has(path) || newLanguage) {
      if (!options.dryRun) {
        NodeFS.writeFileSync(file, result.text);
        git.out(["add", "--", path]);
      }
      files.push({ path, status: options.dryRun ? "would write" : "written", ...counts });
    } else {
      let problems: string[];
      try {
        problems = verifyCatalog(current ?? "", new Map(Object.entries(JSON.parse(result.text))));
      } catch (cause) {
        problems = [String(cause)];
      }
      files.push(
        problems.length === 0
          ? {
              path,
              status: "keys match",
              detail: "merged by git; same keys, other bytes",
              ...counts,
            }
          : { path, status: "refused", detail: `merged by git, but:\n${problems.join("\n")}` },
      );
    }
  }
  return { ok: files.every((file) => file.status !== "refused"), files };
}

const TEST_PATH =
  /(^|\/)(test|tests|__tests__|__mocks__|fixtures?|testing|scenarios)\/|\.(test|spec)\.|testkit|(^|\/)packages\/[^/]+-testing\/|\/i18n\/translations\//;
const CODE_PATH = /\.(?:[cm]?[jt]sx?|json|swift|kt|rs|html)$/;
const isAppCode = (path: string) =>
  /^(apps|packages)\//.test(path) && CODE_PATH.test(path) && !TEST_PATH.test(path);

const URL_HOST =
  /\b(?:https?|wss?):\/\/(?:[^\s/@'"`]+@)?(\[[0-9a-fA-F:]+\]|[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*)/g;

/** Literal hosts in URLs; a host built from a template (`${…}`) is left out. */
export function extractHosts(text: string): string[] {
  const hosts = new Set<string>();
  for (const match of text.matchAll(URL_HOST)) hosts.add(match[1]!.toLowerCase());
  return [...hosts];
}

const NETWORK_CALL =
  /\bfetch\s*\(|\bnew\s+WebSocket\s*\(|\bnew\s+EventSource\s*\(|\bHttpClient\w*\b|\bhttps?\.(?:request|get)\s*\(|(?:from|require\()\s*["'](?:node:)?https?["']|\baxios\b|\bundici\b|\bsendBeacon\b|\bXMLHttpRequest\b|\bnet\.(?:request|fetch)\s*\(/;

const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
] as const;

/** Every dependency at a revision, keyed `<package.json>: <name> (<field>)`, plus pnpm catalog entries. */
function dependencies(git: Git, rev: string): Map<string, string> {
  const found = new Map<string, string>();
  const manifests = git
    .lines(["ls-tree", "-r", "--name-only", rev])
    .filter((path) => /(?:^|\/)package\.json$/.test(path) && !path.startsWith(".repos/"));
  for (const path of manifests) {
    let manifest: Partial<Record<string, Record<string, string>>>;
    try {
      manifest = JSON.parse(git.show(rev, path) ?? "{}");
    } catch {
      continue;
    }
    for (const field of DEPENDENCY_FIELDS) {
      for (const [name, version] of Object.entries(manifest[field] ?? {})) {
        found.set(`${path}: ${name} (${field})`, version);
      }
    }
  }
  const catalog = /^catalog:\n((?:(?:  .*|\s*#.*)?\n)*)/m.exec(
    git.show(rev, "pnpm-workspace.yaml") ?? "",
  );
  for (const match of (catalog?.[1] ?? "").matchAll(/^ {2}"?([^"#:\s][^":]*)"?:\s*(.+)$/gm)) {
    found.set(`pnpm-workspace.yaml: ${match[1]} (catalog)`, match[2]!.trim());
  }
  return found;
}

interface AddedLine {
  readonly path: string;
  readonly line: number;
  readonly text: string;
}

/** Added lines, numbered in the new file, from `git diff -U0` output. */
export function parseAddedLines(diff: string): AddedLine[] {
  const added: AddedLine[] = [];
  let path = "";
  let next = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) {
      path = line.startsWith("+++ b/") ? line.slice(6) : "";
    } else if (line.startsWith("@@")) {
      next = Number(/\+(\d+)/.exec(line)?.[1] ?? 0);
    } else if (line.startsWith("+") && path) {
      added.push({ path, line: next++, text: line.slice(1) });
    }
  }
  return added;
}

const FILE_LINE_REF = /`([A-Za-z0-9_./@()[\]-]+\.[A-Za-z0-9]+):(\d+)(?:-\d+)?`/g;

interface StaleReference {
  readonly reference: string;
  readonly was: string;
  readonly now: string | null;
  /** The line that now holds the old text, when exactly one does. */
  readonly suggestion?: number;
}

/**
 * `file:line` references in the fork docs whose named line no longer holds what it held before the
 * merge. `before` and `after` read a file at the old fork commit and at the merged branch.
 * References already rewritten in `afterForkMd` are not reported.
 */
export function staleReferences(
  beforeForkMd: string,
  afterForkMd: string,
  read: (side: "before" | "after", path: string) => string | null,
): StaleReference[] {
  const stillNamed = new Set(
    [...afterForkMd.matchAll(FILE_LINE_REF)].map((match) => `${match[1]}:${match[2]}`),
  );
  const seen = new Set<string>();
  const stale: StaleReference[] = [];
  for (const match of beforeForkMd.matchAll(FILE_LINE_REF)) {
    const reference = `${match[1]}:${match[2]}`;
    if (seen.has(reference) || !stillNamed.has(reference)) continue;
    seen.add(reference);
    const line = Number(match[2]);
    const was = read("before", match[1]!)?.split("\n")[line - 1];
    if (was === undefined) continue;
    const afterLines = read("after", match[1]!)?.split("\n");
    const now = afterLines?.[line - 1] ?? null;
    if (now === was) continue;
    const holders = afterLines?.flatMap((text, index) => (text === was ? [index + 1] : [])) ?? [];
    stale.push({
      reference,
      was: was.trim(),
      now: now?.trim() ?? null,
      ...(holders.length === 1 ? { suggestion: holders[0] } : {}),
    });
  }
  return stale;
}

/** File paths listed in fork/upstream-files.md, one `- \`path\`: ...` entry each. */
export function forkTableFiles(upstreamFilesMd: string): string[] {
  return [...upstreamFilesMd.matchAll(/^- `([^`]+)`/gm)].map((match) => match[1]!);
}

const setDifference = (a: Iterable<string>, b: Iterable<string>) => {
  const without = new Set(b);
  return [...new Set(a)].filter((item) => !without.has(item)).sort();
};

function grepNames(git: Git, rev: string, pattern: RegExp, paths: ReadonlyArray<string>) {
  const names = new Set<string>();
  for (const path of git.lines(["ls-tree", "-r", "--name-only", rev, "--", ...paths])) {
    if (TEST_PATH.test(path) || !/\.[cm]?[jt]sx?$/.test(path)) continue;
    for (const match of (git.show(rev, path) ?? "").matchAll(pattern)) names.add(match[1]!);
  }
  return names;
}

function rpcMethods(git: Git, rev: string) {
  const methods = new Set<string>();
  for (const path of git.lines([
    "ls-tree",
    "-r",
    "--name-only",
    rev,
    "--",
    "packages/contracts/src",
  ])) {
    if (TEST_PATH.test(path) || !path.endsWith(".ts")) continue;
    const text = git.show(rev, path) ?? "";
    for (const match of text.matchAll(/_WS_METHOD\s*=\s*"([^"]+)"/g)) methods.add(match[1]!);
    for (const block of text.matchAll(/_METHODS\s*=\s*\{([\s\S]*?)\n\}/g)) {
      for (const match of block[1]!.matchAll(/:\s*"([^"]+)"/g)) methods.add(match[1]!);
    }
  }
  return methods;
}

interface Report {
  readonly from: string;
  readonly to: string;
  readonly branch: string;
  readonly newWorkflows: ReadonlyArray<string>;
  readonly workflowsNotInForkMd: ReadonlyArray<string>;
  readonly newHosts: ReadonlyArray<{ host: string; at: string }>;
  readonly newNetworkCalls: ReadonlyArray<string>;
  /** Dependencies upstream added or changed: `where: name (field) from -> to`. */
  readonly newDependencies: ReadonlyArray<string>;
  readonly newSettingsIds: ReadonlyArray<string>;
  readonly newPaletteItems: ReadonlyArray<string>;
  readonly newRoutes: ReadonlyArray<string>;
  readonly newRpcMethods: ReadonlyArray<string>;
  readonly newMcpTools: ReadonlyArray<string>;
  readonly newPackages: ReadonlyArray<string>;
  readonly newProviderDrivers: ReadonlyArray<string>;
  readonly tableMissing: ReadonlyArray<string>;
  readonly tableExtra: ReadonlyArray<string>;
  readonly staleReferences: ReadonlyArray<StaleReference>;
  /** Web browser tests to run, relative to apps/web: the fork's own, ones it changed, and ones beside files it changed. */
  readonly browserTests: ReadonlyArray<string>;
}

function report(
  repo: string,
  options: { from: string; to: string; branch: string; before: string },
): Report {
  const git = gitIn(repo);
  const { from, to, branch, before } = options;
  const addedFiles = (paths: ReadonlyArray<string>) =>
    git.lines(["diff", "--name-only", "--no-renames", "--diff-filter=A", from, to, "--", ...paths]);

  const workflows = git.lines(["ls-tree", "-r", "--name-only", branch, "--", ".github/workflows"]);
  const forkDocs = (rev: string) =>
    ["fork/FORK.md", "fork/upstream-files.md"].map((path) => git.show(rev, path) ?? "").join("\n");
  const forkMd = git.show(branch, "fork/FORK.md") ?? "";
  const workflowsNotInForkMd = workflows.filter((path) => {
    const name = path.split("/").at(-1)!;
    return !name.startsWith("fork-") && !forkMd.includes(`\n- \`${name}\``);
  });

  const added = parseAddedLines(
    git.out([
      "diff",
      "-U0",
      "--no-color",
      "--no-renames",
      "--diff-filter=AM",
      from,
      to,
      "--",
      "apps",
      "packages",
    ]),
  ).filter((line) => isAppCode(line.path));
  const oldHosts = new Set<string>();
  const grep = git.run([
    "grep",
    "-I",
    "-o",
    "-E",
    "(https?|wss?)://[A-Za-z0-9.@:-]+",
    from,
    "--",
    "apps",
    "packages",
  ]);
  for (const line of grep.stdout.split("\n")) {
    const [, path, ...rest] = line.split(":");
    if (path && isAppCode(path))
      for (const host of extractHosts(rest.join(":"))) oldHosts.add(host);
  }
  const newHosts = new Map<string, string>();
  for (const line of added) {
    for (const host of extractHosts(line.text)) {
      if (!oldHosts.has(host) && !newHosts.has(host))
        newHosts.set(host, `${line.path}:${line.line}`);
    }
  }
  const newNetworkCalls = added
    .filter((line) => NETWORK_CALL.test(line.text))
    .map((line) => `${line.path}:${line.line}  ${line.text.trim().slice(0, 140)}`);

  const oldDependencies = dependencies(git, from);
  const newDependencies = [...dependencies(git, to)]
    .filter(([key, version]) => oldDependencies.get(key) !== version)
    .map(([key, version]) => `${key} ${oldDependencies.get(key) ?? "(new)"} -> ${version}`)
    .sort();

  const names = (pattern: RegExp, paths: ReadonlyArray<string>) =>
    setDifference(grepNames(git, to, pattern, paths), grepNames(git, from, pattern, paths));
  const routes = (rev: string) =>
    [
      ...(git.show(rev, "apps/web/src/routeTree.gen.ts") ?? "").matchAll(/fullPath: '([^']+)'/g),
    ].map((m) => m[1]!);
  const dirs = (rev: string) => git.lines(["ls-tree", "-d", "--name-only", rev, "packages/"]);

  const touched = git.lines([
    "diff",
    "--name-only",
    "--diff-filter=MDR",
    `${to}...${branch}`,
    "--",
    ".",
    ":!fork/*",
    ":!*/fork/*",
    ":!.github/workflows/fork-*",
  ]);
  const table = forkTableFiles(git.show(branch, "fork/upstream-files.md") ?? "");
  const forkChanged = git.lines(["diff", "--name-only", `${to}...${branch}`, "--", "apps/web"]);
  const besideChanged = new Set(
    forkChanged.map((path) => {
      const name = NodePath.posix.basename(path);
      return `${NodePath.posix.dirname(path)}/${name.split(".")[0]}.`;
    }),
  );
  const browserTests = git
    .lines(["ls-tree", "-r", "--name-only", branch, "--", "apps/web"])
    .filter((path) => /\.browser\.test\.tsx?$/.test(path))
    .filter(
      (path) =>
        path.includes("/fork/") ||
        forkChanged.includes(path) ||
        [...besideChanged].some((prefix) => path.startsWith(prefix)),
    )
    .map((path) => path.slice("apps/web/".length));

  return {
    from,
    to,
    branch,
    newWorkflows: addedFiles([".github/workflows"]),
    workflowsNotInForkMd,
    newHosts: [...newHosts]
      .map(([host, at]) => ({ host, at }))
      .sort((a, b) => a.host.localeCompare(b.host)),
    newNetworkCalls,
    newDependencies,
    newSettingsIds: names(/^\s+id: "([^"]+)",/gm, [
      "apps/web/src/components/settings/settingsSearch.ts",
    ]),
    newPaletteItems: names(/\bvalue: "([^"]+)"/g, ["apps/web/src/components"]).filter((value) =>
      value.includes(":"),
    ),
    newRoutes: setDifference(routes(to), routes(from)),
    newRpcMethods: setDifference(rpcMethods(git, to), rpcMethods(git, from)),
    newMcpTools: names(/Tool\.make\(\s*"([^"]+)"/g, ["apps/server/src/mcp"]),
    newPackages: setDifference(dirs(to), dirs(from)),
    newProviderDrivers: addedFiles(["apps/server/src/provider/Drivers"]).filter((path) =>
      /Driver\.ts$/.test(path),
    ),
    tableMissing: setDifference(touched, table),
    tableExtra: setDifference(table, touched),
    browserTests,
    staleReferences: staleReferences(forkDocs(before), forkDocs(branch), (side, path) =>
      git.show(side === "before" ? before : branch, path),
    ),
  };
}

function printReport(result: Report) {
  const section = (title: string, items: ReadonlyArray<string>) => {
    console.log(`\n${title}: ${items.length === 0 ? "none" : items.length}`);
    for (const item of items) console.log(`  ${item}`);
  };
  console.log(`Upstream ${result.from}..${result.to}, branch ${result.branch}`);
  section("New workflow files", result.newWorkflows);
  section("Workflows not in fork/FORK.md's Inherited workflows list", result.workflowsNotInForkMd);
  section(
    "New URL hosts in app code",
    result.newHosts.map(({ host, at }) => `${host}  (${at})`),
  );
  section("New network call sites in app code", result.newNetworkCalls);
  section("New or changed dependencies", result.newDependencies);
  section("New settings ids", result.newSettingsIds);
  section("New palette items", result.newPaletteItems);
  section("New routes", result.newRoutes);
  section("New RPC methods", result.newRpcMethods);
  section("New MCP tools", result.newMcpTools);
  section("New packages", result.newPackages);
  section("New provider drivers", result.newProviderDrivers);
  section(
    "Browser tests to run (paths relative to apps/web; run them from apps/web)",
    result.browserTests,
  );
  section("Touched upstream files missing from fork/upstream-files.md", result.tableMissing);
  section("fork/upstream-files.md entries the fork no longer touches", result.tableExtra);
  section(
    "fork/ docs file:line references whose line changed",
    result.staleReferences.map(
      (stale) =>
        `${stale.reference}${stale.suggestion ? ` -> line ${stale.suggestion}` : " (text not found once)"}\n      was: ${stale.was}`,
    ),
  );
}

interface LandResult {
  readonly status: "landed" | "stop";
  readonly reason?: string;
  readonly from?: string;
  readonly to?: string;
  readonly lockfileChanged?: boolean;
  readonly next?: ReadonlyArray<string>;
}

// The doer's worktree is clean, installed and at main's tip once main is pushed: the build uses it.
function nightlyBuildCommand(checkout: string) {
  const quote = JSON.stringify;
  return `node ${quote(NodePath.join(checkout, "scripts", "fork", "nightlyBuild.ts"))} --repo ${quote(checkout)}`;
}

// Plain `git worktree remove` can leave the folder behind on macOS; the script finishes it.
function removeWorktreeCommand(git: Git, worktree: string) {
  const repo = git.out(["rev-parse", "--show-toplevel"]).trim();
  const script = NodePath.join(repo, "scripts", "fork", "removeWorktrees.ts");
  const quote = JSON.stringify;
  return `node ${quote(script)} --repo ${quote(repo)} --worktrees ${quote(NodePath.dirname(worktree))} --path ${quote(worktree)} --yes --force`;
}

/** What the reviewer passed: `land` refuses anything else. */
interface Reviewed {
  readonly branch: string;
  readonly tip: string;
  readonly commit: string;
  readonly tag: string;
}

export function land(repo: string, { branch, tip, commit, tag }: Reviewed): LandResult {
  const git = gitIn(repo);
  const stop = (reason: string): LandResult => ({ status: "stop", reason });
  if (!OBJECT_ID.test(tip)) return stop(`--tip must be the full sha from PASS, not ${tip}.`);
  if (!git.ok(["rev-parse", "--quiet", "--verify", `refs/heads/${branch}`]))
    return stop(`There is no branch ${branch}.`);
  const current = git.run(["symbolic-ref", "--quiet", "--short", "HEAD"]).stdout.trim();
  if (current !== "main")
    return stop(`The checkout is on ${current || "a detached HEAD"}, not main.`);
  if (git.ok(["rev-parse", "--quiet", "--verify", "MERGE_HEAD"]))
    return stop("A merge is in progress in the checkout.");
  const dirty = git.out(["status", "--porcelain"]).trim();
  if (dirty) return stop(`The checkout has uncommitted or untracked files:\n${dirty}`);
  const fetched = git.run(["fetch", "--no-tags", "--quiet", "origin", "main"]);
  if (fetched.status !== 0) return stop(`Could not fetch origin's main: ${fetched.stderr.trim()}`);
  const from = git.out(["rev-parse", "main"]).trim();
  if (from !== git.out(["rev-parse", "refs/remotes/origin/main"]).trim())
    return stop("main differs from origin/main.");
  const actual = git.out(["rev-parse", `refs/heads/${branch}`]).trim();
  if (actual !== tip)
    return stop(`${branch} is at ${actual}, not the reviewed ${tip}: it changed after review.`);
  if (!git.ok(["merge-base", "--is-ancestor", "main", branch]))
    return stop(`${branch} does not descend from main.`);
  if (!git.ok(["merge-base", "--is-ancestor", commit, branch]))
    return stop(`${branch} does not contain upstream's ${commit}.`);
  const trailers = git.lines([
    "log",
    "--first-parent",
    `--format=%(trailers:key=${TRAILER},valueonly)`,
    `main..${branch}`,
  ]);
  if (!trailers.some((line) => line.trim() === tag))
    return stop(`No first-parent commit on ${branch} carries \`${TRAILER}: ${tag}\`.`);

  git.out(["merge", "--ff-only", "--quiet", branch]);
  const to = git.out(["rev-parse", "main"]).trim();
  const lockfileChanged = !git.ok(["diff", "--quiet", from, to, "--", "pnpm-lock.yaml"]);
  const worktree = git
    .out(["worktree", "list", "--porcelain"])
    .split("\n\n")
    .find((entry) => entry.includes(`\nbranch refs/heads/${branch}`))
    ?.match(/^worktree (.+)$/m)?.[1];
  return {
    status: "landed",
    from,
    to,
    lockfileChanged,
    next: [
      ...(lockfileChanged ? ["vp i"] : []),
      "git push origin main",
      nightlyBuildCommand(worktree ?? git.out(["rev-parse", "--show-toplevel"]).trim()),
      ...(worktree ? [removeWorktreeCommand(git, worktree)] : []),
      `git branch -d ${branch}`,
    ],
  };
}

function realTmpDir(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.TMPDIR || NodeOS.tmpdir();
  try {
    return NodeFS.realpathSync(raw);
  } catch {
    return raw;
  }
}

function vpEnv(repo: string, env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const bin = NodePath.join(repo, "node_modules", ".bin");
  const currentPath = env.PATH ?? "";
  return {
    ...env,
    TMPDIR: realTmpDir(env),
    PATH: currentPath ? `${bin}${NodePath.delimiter}${currentPath}` : bin,
  };
}

function runTool(
  command: string,
  args: ReadonlyArray<string>,
  options: { readonly cwd: string; readonly env: NodeJS.ProcessEnv; readonly log?: string },
): number {
  if (options.log) {
    NodeFS.mkdirSync(NodePath.dirname(options.log), { recursive: true });
    const fd = NodeFS.openSync(options.log, "w");
    try {
      const result = NodeChildProcess.spawnSync(command, [...args], {
        cwd: options.cwd,
        env: options.env,
        stdio: ["ignore", fd, fd],
      });
      if (result.error) throw result.error;
      return result.status ?? 1;
    } finally {
      NodeFS.closeSync(fd);
    }
  }
  const result = NodeChildProcess.spawnSync(command, [...args], {
    cwd: options.cwd,
    env: options.env,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

function resolvePackageDir(repo: string, pkg: string): string {
  const realRepo = NodeFS.realpathSync(repo);
  const target = NodePath.resolve(realRepo, pkg);
  if (target !== realRepo && !target.startsWith(`${realRepo}${NodePath.sep}`)) {
    throw new Error(`--pkg must stay inside the repository: ${pkg}`);
  }
  return target;
}

function main(argv: ReadonlyArray<string>): number {
  const { values, positionals } = NodeUtil.parseArgs({
    args: [...argv],
    allowPositionals: true,
    options: {
      json: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      base: { type: "string" },
      fork: { type: "string" },
      upstream: { type: "string" },
      from: { type: "string" },
      to: { type: "string" },
      branch: { type: "string" },
      before: { type: "string" },
      repo: { type: "string" },
      tip: { type: "string" },
      commit: { type: "string" },
      tag: { type: "string" },
      log: { type: "string" },
      pkg: { type: "string" },
      "message-file": { type: "string" },
    },
  });
  const repo = gitIn(values.repo ?? process.cwd())
    .out(["rev-parse", "--show-toplevel"])
    .trim();
  const emit = (result: unknown, print: () => void) =>
    values.json ? console.log(JSON.stringify(result, null, 2)) : print();

  switch (positionals[0]) {
    case "preflight": {
      const result = preflight(repo);
      emit(result, () => {
        console.log(`${result.status}${result.reason ? `: ${result.reason}` : ""}`);
        if (result.tag)
          console.log(
            `upstream ${result.tag} (${result.commit}), main is ${result.behind ?? "?"} commits behind`,
          );
        if (result.branch) console.log(`branch ${result.branch}`);
        if (result.status === "nothing-to-do")
          console.log(
            result.nightly
              ? `main is already nightly ${result.nightly}`
              : "main has no nightly yet: build it",
          );
        if (result.pushed) console.log(`pushed ${result.pushed} unpushed commits on main first`);
        for (const left of result.unfinishedBranches)
          console.log(
            `unfinished earlier branch: ${left.branch}${left.worktree ? ` (${left.worktree})` : ""}: ${left.state.join(", ")}`,
          );
      });
      return result.status === "go"
        ? EXIT.ok
        : result.status === "nothing-to-do"
          ? EXIT.nothingToDo
          : EXIT.stop;
    }
    case "catalogs": {
      const result = catalogs(repo, {
        ...(values.base ? { base: values.base } : {}),
        ...(values.fork ? { fork: values.fork } : {}),
        ...(values.upstream ? { upstream: values.upstream } : {}),
        dryRun: values["dry-run"],
      });
      emit(result, () => {
        for (const file of result.files) {
          const counts = file.added === undefined ? "" : ` (+${file.added} -${file.dropped})`;
          console.log(
            `${file.status.padEnd(11)} ${file.path}${counts}${file.detail ? `\n  ${file.detail.replaceAll("\n", "\n  ")}` : ""}`,
          );
        }
      });
      return result.ok ? EXIT.ok : EXIT.stop;
    }
    case "report": {
      if (!values.from || !values.to) throw new Error("report needs --from and --to");
      const result = report(repo, {
        from: values.from,
        to: values.to,
        branch: values.branch ?? "HEAD",
        before: values.before ?? "main",
      });
      emit(result, () => printReport(result));
      return EXIT.ok;
    }
    case "land": {
      const { branch, tip, commit, tag } = values;
      if (!branch || !tip || !commit || !tag)
        throw new Error("land needs --branch, --tip, --commit and --tag");
      const result = land(repo, { branch, tip, commit, tag });
      emit(result, () => {
        if (result.status === "stop") return console.log(`stop: ${result.reason}`);
        console.log(
          `main fast-forwarded ${result.from?.slice(0, 10)}..${result.to?.slice(0, 10)}. Run next:`,
        );
        for (const command of result.next ?? []) console.log(`  ${command}`);
      });
      return result.status === "landed" ? EXIT.ok : EXIT.stop;
    }
    case "check-changed": {
      const vp = NodePath.join(repo, "node_modules", ".bin", "vp");
      return runTool(vp, ["run", "check:changed", "--timeout", "1800"], {
        cwd: repo,
        env: { ...vpEnv(repo), FORK_SKIP_HIDDEN_TESTS: "1" },
        ...(values.log ? { log: values.log } : {}),
      });
    }
    case "browser-tests": {
      const files = positionals.slice(1);
      if (files.length === 0)
        throw new Error("browser-tests needs one or more test file paths relative to apps/web");
      const vp = NodePath.join(repo, "node_modules", ".bin", "vp");
      return runTool(vp, ["test", "run", ...files], {
        cwd: NodePath.join(repo, "apps", "web"),
        env: vpEnv(repo),
        ...(values.log ? { log: values.log } : {}),
      });
    }
    case "test-file": {
      const files = positionals.slice(1);
      if (files.length === 0) throw new Error("test-file needs one or more test file paths");
      const vp = NodePath.join(repo, "node_modules", ".bin", "vp");
      return runTool(vp, ["test", "run", ...files], {
        cwd: resolvePackageDir(repo, values.pkg ?? "."),
        env: vpEnv(repo),
        ...(values.log ? { log: values.log } : {}),
      });
    }
    case "vp-check": {
      const paths = positionals.slice(1);
      const vp = NodePath.join(repo, "node_modules", ".bin", "vp");
      return runTool(vp, ["run", "check", ...paths], {
        cwd: repo,
        env: vpEnv(repo),
        ...(values.log ? { log: values.log } : {}),
      });
    }
    case "playwright-install": {
      const playwright = NodePath.join(repo, "apps", "web", "node_modules", ".bin", "playwright");
      return runTool(playwright, ["install", "chromium"], {
        cwd: NodePath.join(repo, "apps", "web"),
        env: vpEnv(repo),
        ...(values.log ? { log: values.log } : {}),
      });
    }
    case "commit": {
      const messageFile = values["message-file"];
      if (!messageFile) throw new Error("commit needs --message-file");
      const env = { ...vpEnv(repo), NODE_ENV: "production" };
      const files = positionals.slice(1);
      if (files.length > 0) {
        const staged = runTool("git", ["-C", repo, "add", "--", ...files], { cwd: repo, env });
        if (staged !== 0) return staged;
      }
      return runTool("git", ["-C", repo, "commit", "-F", messageFile], { cwd: repo, env });
    }
    default:
      throw new Error(
        "Usage: merge-upstream.ts preflight|catalogs|report|land|check-changed|browser-tests|test-file|vp-check|playwright-install|commit [--json]",
      );
  }
}

if (import.meta.main) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (cause) {
    console.error(cause instanceof Error ? cause.message : String(cause));
    process.exitCode = EXIT.error;
  }
}
