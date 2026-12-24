#!/usr/bin/env node
// Removes worktrees completely, folder and git record: one by `--path`, or every merged one with
// `--merged`. A dry run unless `--yes`; uncommitted work is kept unless `--force`. See fork/FORK.md,
// "Removing worktrees completely".

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";

import {
  isRecordGoneLeftover,
  makeGitExecute,
  removeWorktreeCompletely,
} from "../../apps/server/src/fork/worktreeRemoval.ts";
import { ORPHAN_WORKTREE_GRACE_MS } from "../../apps/server/src/storageCleanup.ts";

export interface RemoveWorktreesInput {
  /** Any checkout of the repository. */
  readonly repo: string;
  /** The project's worktrees folder, such as `~/.t3/worktrees/<project>`. */
  readonly worktrees: string;
  readonly path: Option.Option<string>;
  readonly merged: boolean;
  /** The branch a merged worktree's commit must be in. */
  readonly base: string;
  readonly yes: boolean;
  /** With `path`: also discard uncommitted changes, or a folder whose git record is gone. */
  readonly force: boolean;
}

export interface Outcome {
  readonly path: string;
  /** A leftover is a folder whose git record is gone; only `--path` removes it. */
  readonly outcome: "would remove" | "removed" | "skipped" | "leftover" | "failed";
  readonly reason: string;
}

export class RemoveWorktreesError extends Schema.TaggedError<RemoveWorktreesError>()(
  "RemoveWorktreesError",
  { detail: Schema.String },
) {
  override get message(): string {
    return this.detail;
  }
}

export const removeWorktrees = Effect.fn("removeWorktrees")(function* (
  input: RemoveWorktreesInput,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const execute = yield* makeGitExecute;
  const git = (cwd: string, ...args: string[]) =>
    execute({ operation: "removeWorktrees", cwd, args, allowNonZeroExit: true });
  const real = (target: string) => fs.realPath(target).pipe(Effect.orElseSucceed(() => target));
  const inside = (parent: string, child: string) => {
    const relative = path.relative(parent, child);
    return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
  };

  const repo = yield* real(path.resolve(input.repo));
  const folder = yield* real(path.resolve(input.worktrees));
  if (repo === folder || inside(folder, repo) || inside(repo, folder))
    return yield* new RemoveWorktreesError({
      detail: "The worktrees folder and the repository must be separate folders.",
    });
  const common = yield* git(repo, "rev-parse", "--git-common-dir");
  if (common.exitCode !== 0)
    return yield* new RemoveWorktreesError({ detail: `${repo} is not a git repository.` });
  const recordsDir = path.join(yield* real(path.resolve(repo, common.stdout.trim())), "worktrees");
  const baseTip = (yield* git(
    repo,
    "rev-parse",
    "--verify",
    "--quiet",
    `${input.base}^{commit}`,
  )).stdout.trim();
  if (input.merged && baseTip === "")
    return yield* new RemoveWorktreesError({ detail: `${input.base} is not a branch of ${repo}.` });
  const now = yield* Clock.currentTimeMillis;

  // `git worktree list` names each registered worktree with its commit, and marks detached ones.
  const registered = new Map<string, { head: string; detached: boolean }>();
  let current: string | undefined;
  for (const line of (yield* git(repo, "worktree", "list", "--porcelain")).stdout.split("\n")) {
    if (line.startsWith("worktree ")) {
      current = yield* real(line.slice("worktree ".length));
      registered.set(current, { head: "", detached: false });
    } else if (current !== undefined && line.startsWith("HEAD "))
      registered.get(current)!.head = line.slice("HEAD ".length);
    else if (current !== undefined && line === "detached") registered.get(current)!.detached = true;
  }

  // `force` is set only for a worktree named by `--path` together with `--force`.
  const describe = Effect.fnUntraced(function* (target: string) {
    const plan = (outcome: Outcome["outcome"], reason: string, force = false) => ({
      path: target,
      outcome,
      reason,
      force,
    });
    const skip = (reason: string) => plan("skipped", reason);
    const remove = (reason: string, force = false) => plan("would remove", reason, force);
    if (!inside(folder, target)) return skip("outside the worktrees folder");
    const entry = registered.get(target);
    const exists = yield* fs.exists(target).pipe(Effect.orElseSucceed(() => true));
    if (entry !== undefined && !exists) return remove("folder already gone; git's record is left");
    if (entry !== undefined) {
      const status = yield* git(
        target,
        "-c",
        "status.showUntrackedFiles=normal",
        "status",
        "--porcelain",
      );
      const changed = status.stdout.split("\n").filter(Boolean).length;
      const changes =
        status.exitCode !== 0
          ? "git can't read its status, so it may hold uncommitted work"
          : changed > 0
            ? `has uncommitted changes (${changed} ${changed === 1 ? "file" : "files"})`
            : null;
      if (!input.merged)
        return changes === null
          ? remove("asked for")
          : input.force
            ? remove(`${changes}; --force discards them`, true)
            : skip(`${changes}; add --force to discard them`);
      if (changes !== null) return skip(changes);
      if (entry.detached) return skip("detached; it has no branch to check");
      if (entry.head === baseTip) return skip(`at the tip of ${input.base}; it may be new`);
      const merged = yield* git(repo, "merge-base", "--is-ancestor", entry.head, input.base);
      if (merged.exitCode !== 0) return skip(`not merged into ${input.base}`);
      // Storage cleanup's grace period for orphans: a folder this new may have an agent starting.
      const modified = yield* fs.stat(target).pipe(
        Effect.map((info) => Option.getOrNull(info.mtime)?.getTime() ?? now),
        Effect.orElseSucceed(() => now),
      );
      if (modified > now - ORPHAN_WORKTREE_GRACE_MS)
        return skip("changed in the last hour; it may be in use");
      return remove(`merged into ${input.base}`);
    }
    if (yield* isRecordGoneLeftover(target, recordsDir)) {
      const reason = "git's record is gone, so it may hold uncommitted work";
      if (input.merged) return plan("leftover", `${reason}; remove it with --path and --force`);
      return input.force
        ? remove(`${reason}; --force discards it`, true)
        : skip(`${reason}; add --force to remove it`);
    }
    return exists ? skip("not a worktree of this repository") : skip("nothing there");
  });

  let targets: string[];
  if (Option.isSome(input.path)) {
    targets = [yield* real(path.resolve(input.path.value))];
  } else if (input.merged) {
    const names = yield* fs.readDirectory(folder).pipe(Effect.orElseSucceed((): string[] => []));
    const folders: string[] = [];
    for (const name of [...names].sort()) {
      const target = path.join(folder, name);
      const isDirectory = yield* fs.stat(target).pipe(
        Effect.map((info) => info.type === "Directory"),
        Effect.orElseSucceed(() => false),
      );
      if (isDirectory) folders.push(target);
    }
    const recordOnly = [...registered.keys()].filter(
      (target) => inside(folder, target) && !folders.includes(target),
    );
    targets = [...folders, ...recordOnly];
  } else {
    return yield* new RemoveWorktreesError({ detail: "Give --path <worktree> or --merged." });
  }

  const outcomes: Outcome[] = [];
  for (const target of targets) {
    const { force, ...planned } = yield* describe(target);
    if (planned.outcome !== "would remove" || !input.yes) {
      outcomes.push(planned);
      continue;
    }
    outcomes.push(
      yield* removeWorktreeCompletely({
        operation: "removeWorktrees",
        cwd: repo,
        worktreePath: target,
        force,
        execute,
        run: (args, cwd) => execute({ operation: "removeWorktrees", cwd, args }),
        worktreesRoots: [path.dirname(folder)],
      }).pipe(
        Effect.map((): Outcome => ({ ...planned, outcome: "removed" })),
        Effect.catch((error) =>
          Effect.succeed<Outcome>({ path: target, outcome: "failed", reason: error.detail }),
        ),
      ),
    );
  }
  return outcomes;
});

const command = Command.make(
  "remove-worktrees",
  {
    repo: Flag.String("repo").pipe(Flag.withDescription("Any checkout of the repository.")),
    worktrees: Flag.String("worktrees").pipe(
      Flag.withDescription("The project's worktrees folder, such as ~/.t3/worktrees/<project>."),
    ),
    path: Flag.String("path").pipe(
      Flag.withDescription(
        "Remove this one worktree. One with uncommitted changes, or whose git record is gone, also needs --force.",
      ),
      Flag.optional,
    ),
    merged: Flag.Boolean("merged").pipe(
      Flag.withDescription(
        "Remove every clean worktree whose own commits are in --base and that has not changed in the last hour.",
      ),
      Flag.withDefault(false),
    ),
    base: Flag.String("base").pipe(
      Flag.withDescription("The default branch."),
      Flag.withDefault("main"),
    ),
    yes: Flag.Boolean("yes").pipe(
      Flag.withDescription("Remove for real. Without it, only print what would be removed."),
      Flag.withDefault(false),
    ),
    force: Flag.Boolean("force").pipe(
      Flag.withDescription(
        "With --path: discard the worktree's uncommitted changes, or a folder whose git record is gone.",
      ),
      Flag.withDefault(false),
    ),
  },
  (input) =>
    Effect.gen(function* () {
      const outcomes = yield* removeWorktrees(input);
      const leftovers = outcomes.filter((entry) => entry.outcome === "leftover");
      for (const { outcome, path, reason } of outcomes.filter(
        (entry) => !leftovers.includes(entry),
      ))
        yield* Console.log(`${outcome.padEnd(12)} ${path}  (${reason})`);
      if (leftovers.length > 0)
        yield* Console.log(
          "\nLeftovers git no longer lists. Check each, then remove it with --path and --force:",
        );
      for (const { path, reason } of leftovers) yield* Console.log(`  ${path}  (${reason})`);
      if (outcomes.length === 0) yield* Console.log("Nothing to remove.");
      if (!input.yes && outcomes.some((entry) => entry.outcome === "would remove"))
        yield* Console.log("Dry run: nothing was removed. Add --yes to remove.");
      // A worktree asked for by path that is skipped was refused.
      const failed = outcomes.filter(
        (entry) =>
          entry.outcome === "failed" || (Option.isSome(input.path) && entry.outcome === "skipped"),
      ).length;
      if (failed > 0)
        return yield* new RemoveWorktreesError({ detail: `${failed} could not be removed.` });
    }),
).pipe(Command.withDescription("Remove worktrees completely, with nothing left on disk."));

if (import.meta.main) {
  Command.run(command, { version: "0.0.0" }).pipe(
    Effect.provide(NodeServices.layer),
    NodeRuntime.runMain,
  );
}
