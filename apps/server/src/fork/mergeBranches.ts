// @effect-diagnostics nodeBuiltinImport:off
import * as NodeOS from "node:os";

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import type * as GitVcsDriver from "../vcs/GitVcsDriver.ts";

/** Lives beside the state folder (`~/.t13z`), and the owner edits it by hand. */
export const MERGE_BRANCHES_FILE_NAME = "merge-branches.json";

const MergeBranchesFile = Schema.Record(Schema.String, Schema.String);
const decode = Schema.decodeUnknownOption(Schema.fromJsonString(MergeBranchesFile));

type Execute = GitVcsDriver.GitVcsDriver["Service"]["execute"];

/**
 * The file's map from a project folder to the local branch its work is merged into, with each
 * folder resolved. A missing file is an empty map; a broken one is logged and read as empty.
 */
export const readMergeBranches = Effect.fn("ForkMergeBranches.read")(function* (stateDir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const filePath = path.join(path.dirname(stateDir), MERGE_BRANCHES_FILE_NAME);
  const raw = yield* fs.readFileString(filePath).pipe(Effect.option);
  if (raw._tag === "None") return new Map<string, string>();
  const parsed = decode(raw.value);
  if (parsed._tag === "None") {
    yield* Effect.logWarning(
      `${MERGE_BRANCHES_FILE_NAME} was not read: it must be a JSON object from project folder to branch name.`,
      { path: filePath },
    );
    return new Map<string, string>();
  }
  const branches = new Map<string, string>();
  for (const [folder, branch] of Object.entries(parsed.value)) {
    const expanded =
      folder === "~" || folder.startsWith("~/") ? NodeOS.homedir() + folder.slice(1) : folder;
    if (branch.trim() !== "") branches.set(path.resolve(expanded), branch.trim());
  }
  return branches;
});

/**
 * Whether the worktree's branch has commits of its own and all of them are in the local
 * `mergeBranch` of the project checkout. A branch still at its starting commit (its oldest reflog
 * entry) is not merged, so a new thread that has not committed yet keeps its worktree.
 */
export const mergedIntoBranch = Effect.fn("ForkMergeBranches.merged")(function* (input: {
  readonly execute: Execute;
  readonly repositoryCwd: string;
  readonly worktreePath: string;
  readonly branch: string;
  readonly headSha: string;
  readonly mergeBranch: string;
}) {
  const run = (operation: string, cwd: string, args: ReadonlyArray<string>) =>
    input.execute({ operation, cwd, args, allowNonZeroExit: true });
  const target = yield* run("ForkMergeBranches.resolveTarget", input.repositoryCwd, [
    "rev-parse",
    "--verify",
    "--quiet",
    `refs/heads/${input.mergeBranch}^{commit}`,
  ]);
  if (target.exitCode !== 0) return false;
  const contained = yield* run("ForkMergeBranches.contained", input.worktreePath, [
    "merge-base",
    "--is-ancestor",
    input.headSha,
    target.stdout.trim(),
  ]);
  if (contained.exitCode !== 0) return false;
  const reflog = yield* run("ForkMergeBranches.reflog", input.worktreePath, [
    "reflog",
    "show",
    "--format=%H",
    `refs/heads/${input.branch}`,
    "--",
  ]);
  const start = reflog.stdout.trim().split("\n").at(-1)?.trim();
  return reflog.exitCode === 0 && start !== undefined && start !== "" && start !== input.headSha;
});
