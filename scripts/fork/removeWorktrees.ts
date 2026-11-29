#!/usr/bin/env node
// Removes worktrees completely, folder and git record: one by `--path`, or every merged one with
// `--merged`. A dry run unless `--yes`. See FORK.md, "Removing worktrees completely".

import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { Command, Flag } from "effect/cli";

import {
  makeGitExecute,
  removeWorktreeCompletely,
} from "../../apps/server/src/fork/worktreeRemoval.ts";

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
}

export interface Outcome {
  readonly path: string;
  readonly outcome: "would remove" | "removed" | "skipped" | "failed";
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

  // `git worktree list` names each registered worktree with its commit.
  const registered = new Map<string, string>();
  let current: string | undefined;
  for (const line of (yield* git(repo, "worktree", "list", "--porcelain")).stdout.split("\n")) {
    if (line.startsWith("worktree ")) current = yield* real(line.slice("worktree ".length));
    else if (line.startsWith("HEAD ") && current !== undefined)
      registered.set(current, line.slice("HEAD ".length));
  }

  const describe = Effect.fnUntraced(function* (target: string) {
    const skip = (reason: string): Outcome => ({ path: target, outcome: "skipped", reason });
    const remove = (reason: string): Outcome => ({ path: target, outcome: "would remove", reason });
    if (!inside(folder, target)) return skip("outside the worktrees folder");
    const head = registered.get(target);
    const exists = yield* fs.exists(target).pipe(Effect.orElseSucceed(() => true));
    if (head !== undefined && !exists) return remove("folder already gone; git's record is left");
    if (head !== undefined) {
      const status = yield* git(
        target,
        "-c",
        "status.showUntrackedFiles=normal",
        "status",
        "--porcelain",
      );
      if (status.exitCode !== 0 || status.stdout !== "") return skip("has uncommitted changes");
      if (!input.merged) return remove("asked for");
      const merged = yield* git(repo, "merge-base", "--is-ancestor", head, input.base);
      return merged.exitCode === 0
        ? remove(`merged into ${input.base}`)
        : skip(`not merged into ${input.base}`);
    }
    // A removal that stopped partway: the `.git` file names a record git already dropped.
    const gitdir = yield* fs.readFileString(path.join(target, ".git")).pipe(
      Effect.map((text) => /^gitdir: (.+)$/m.exec(text)?.[1]?.trim()),
      Effect.orElseSucceed(() => undefined),
    );
    if (gitdir !== undefined) {
      const record = path.resolve(target, gitdir);
      if (
        (yield* real(path.dirname(record))) === recordsDir &&
        !(yield* fs.exists(record).pipe(Effect.orElseSucceed(() => true)))
      )
        return remove("git's record is already gone; only leftovers remain");
    }
    return exists ? skip("not a worktree of this repository") : skip("nothing there");
  });

  let targets: string[];
  if (Option.isSome(input.path)) {
    targets = [yield* real(path.resolve(input.path.value))];
  } else if (input.merged) {
    const names = yield* fs.readDirectory(folder).pipe(Effect.orElseSucceed((): string[] => []));
    const folders: string[] = [];
    for (const name of names.toSorted()) {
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
    const planned = yield* describe(target);
    if (planned.outcome !== "would remove" || !input.yes) {
      outcomes.push(planned);
      continue;
    }
    outcomes.push(
      yield* removeWorktreeCompletely({
        operation: "removeWorktrees",
        cwd: repo,
        worktreePath: target,
        force: false,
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
      Flag.withDescription("Remove this one worktree."),
      Flag.optional,
    ),
    merged: Flag.Boolean("merged").pipe(
      Flag.withDescription("Remove every worktree whose commit is in --base."),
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
  },
  (input) =>
    Effect.gen(function* () {
      const outcomes = yield* removeWorktrees(input);
      for (const { outcome, path, reason } of outcomes)
        yield* Console.log(`${outcome.padEnd(12)} ${path}  (${reason})`);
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
