import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import { makeGitExecute } from "../../apps/server/src/fork/worktreeRemoval.ts";
import { removeWorktrees } from "./removeWorktrees.ts";

it.live("lists what it would remove, removes only with --yes, and refuses a path outside", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const execute = yield* makeGitExecute;
    const tmp = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "t13z-rmwt-" }));
    // The script's own git calls inherit this, so git never walks up into a real repository.
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        const before = process.env.GIT_CEILING_DIRECTORIES;
        process.env.GIT_CEILING_DIRECTORIES = tmp;
        return before;
      }),
      (before) =>
        Effect.sync(() => {
          if (before === undefined) delete process.env.GIT_CEILING_DIRECTORIES;
          else process.env.GIT_CEILING_DIRECTORIES = before;
        }),
    );
    // The fixture's own commits must not reach the owner's git config (signing, hooks).
    const gitEnv = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
    const git = (cwd: string, ...args: string[]) =>
      execute({ operation: "test", cwd, args, env: gitEnv });
    const commit = (cwd: string, message: string) =>
      git(
        cwd,
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@t",
        "commit",
        "-q",
        "--allow-empty",
        "-m",
        message,
      );
    const repo = path.join(tmp, "repo");
    const folder = path.join(tmp, "worktrees", "repo");
    const recordsDir = path.join(repo, ".git", "worktrees");
    yield* fs.makeDirectory(repo, { recursive: true });
    yield* fs.makeDirectory(folder, { recursive: true });
    yield* git(repo, "init", "-q", "-b", "main");
    yield* fs.writeFileString(path.join(repo, "tracked.txt"), "tracked\n");
    yield* git(repo, "add", ".");
    yield* commit(repo, "init");
    const add = Effect.fn(function* (name: string, branch: "branch" | "detached" = "branch") {
      const worktree = path.join(folder, name);
      yield* git(
        repo,
        "worktree",
        "add",
        "-q",
        ...(branch === "branch" ? ["-b", name, worktree] : ["--detach", worktree, "HEAD~1"]),
      );
      return worktree;
    });
    const edit = (worktree: string) =>
      fs.writeFileString(path.join(worktree, "tracked.txt"), "uncommitted\n");
    const longAgo = new Date("2000-01-01T00:00:00Z");
    const age = (worktree: string) => fs.utimes(worktree, longAgo, longAgo);

    // Worktrees with work merged into main, which then moved on.
    const merged = yield* add("merged");
    yield* commit(merged, "work");
    yield* git(repo, "merge", "-q", "--ff-only", "merged");
    const mergedRecent = yield* add("merged-recent");
    yield* commit(mergedRecent, "more work");
    yield* git(repo, "merge", "-q", "--ff-only", "merged-recent");
    const detached = yield* add("detached", "detached");
    yield* commit(repo, "main moves on");
    // Made at main's tip for an agent about to start.
    const fresh = yield* add("fresh");
    const unmerged = yield* add("unmerged");
    yield* commit(unmerged, "unmerged work");
    const dirty = yield* add("dirty");
    yield* edit(dirty);
    const halfDone = yield* add("half-done");
    yield* edit(halfDone);
    const halfDoneRecord = (yield* git(halfDone, "rev-parse", "--absolute-git-dir")).stdout.trim();
    assert.isTrue(halfDoneRecord.startsWith(`${recordsDir}${path.sep}`), halfDoneRecord);
    yield* fs.remove(halfDoneRecord, { recursive: true });
    const plain = path.join(folder, "plain");
    yield* fs.makeDirectory(plain);
    for (const target of [merged, detached, fresh, unmerged, dirty, halfDone]) yield* age(target);
    const input = {
      repo,
      worktrees: folder,
      path: Option.none<string>(),
      merged: true,
      base: "main",
      yes: false,
    };

    const expected = [
      [detached, "skipped", "detached; it has no branch to check"],
      [dirty, "skipped", "has uncommitted changes (1 file)"],
      [fresh, "skipped", "no commits of its own; it may be new"],
      [
        halfDone,
        "leftover",
        "git's record is gone, so it may hold uncommitted work; remove it with --path",
      ],
      [merged, "would remove", "merged into main"],
      [mergedRecent, "skipped", "changed in the last hour; it may be in use"],
      [plain, "skipped", "not a worktree of this repository"],
      [unmerged, "skipped", "not merged into main"],
    ] as const;
    const dryRun = yield* removeWorktrees(input);
    assert.deepStrictEqual(
      dryRun.map((entry) => [entry.path, entry.outcome, entry.reason]),
      expected.map((entry) => [...entry]),
    );
    for (const [target] of expected) assert.isTrue(yield* fs.exists(target), target);

    const done = yield* removeWorktrees({ ...input, yes: true });
    assert.deepStrictEqual(
      done.filter((entry) => entry.outcome === "removed").map((entry) => entry.path),
      [merged],
    );
    assert.isFalse(yield* fs.exists(merged));
    for (const [target] of expected.filter(([target]) => target !== merged))
      assert.isTrue(yield* fs.exists(target), target);

    // Named by --path, a leftover or a changed worktree is removed only with --yes, after a dry
    // run that says what is discarded.
    for (const [target, reason] of [
      [halfDone, "git's record is gone, so it may hold uncommitted work; --yes discards it"],
      [dirty, "has uncommitted changes (1 file); --yes discards them"],
    ] as const) {
      const one = { ...input, merged: false, path: Option.some(target) };
      assert.deepStrictEqual(yield* removeWorktrees(one), [
        { path: target, outcome: "would remove", reason },
      ]);
      assert.isTrue(yield* fs.exists(path.join(target, "tracked.txt")), target);
      assert.deepStrictEqual(
        (yield* removeWorktrees({ ...one, yes: true })).map((entry) => entry.outcome),
        ["removed"],
      );
      assert.isFalse(yield* fs.exists(target), target);
    }

    const outside = yield* removeWorktrees({ ...input, path: Option.some(repo), yes: true });
    assert.deepStrictEqual(outside, [
      { path: repo, outcome: "skipped", reason: "outside the worktrees folder" },
    ]);
    assert.isTrue(yield* fs.exists(path.join(repo, "tracked.txt")));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
