import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import { makeGitExecute } from "../../apps/server/src/fork/worktreeRemoval.ts";
import { removeWorktrees } from "./removeWorktrees.ts";

// The fixture's own commits must not reach the owner's git config (signing, hooks).
const GIT_ENV = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };

it.live("lists what it would remove, removes only with --yes, and refuses a path outside", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const execute = yield* makeGitExecute;
    const tmp = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "t13z-rmwt-" }));
    const git = (cwd: string, ...args: string[]) =>
      execute({ operation: "test", cwd, args, env: GIT_ENV });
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
    yield* fs.makeDirectory(repo, { recursive: true });
    yield* fs.makeDirectory(folder, { recursive: true });
    yield* git(repo, "init", "-q", "-b", "main");
    yield* fs.writeFileString(path.join(repo, "tracked.txt"), "tracked\n");
    yield* git(repo, "add", ".");
    yield* commit(repo, "init");
    const add = Effect.fn(function* (name: string) {
      const worktree = path.join(folder, name);
      yield* git(repo, "worktree", "add", "-q", "-b", name, worktree);
      return worktree;
    });
    const merged = yield* add("merged");
    const unmerged = yield* add("unmerged");
    yield* commit(unmerged, "work");
    const dirty = yield* add("dirty");
    yield* fs.writeFileString(path.join(dirty, "tracked.txt"), "uncommitted\n");
    const halfDone = yield* add("half-done");
    yield* fs.remove((yield* git(halfDone, "rev-parse", "--absolute-git-dir")).stdout.trim(), {
      recursive: true,
    });
    const plain = path.join(folder, "plain");
    yield* fs.makeDirectory(plain);
    const input = {
      repo,
      worktrees: folder,
      path: Option.none<string>(),
      merged: true,
      base: "main",
      yes: false,
    };

    const expected = [
      [dirty, "skipped", "has uncommitted changes"],
      [halfDone, "would remove", "git's record is already gone; only leftovers remain"],
      [merged, "would remove", "merged into main"],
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
      [halfDone, merged],
    );
    assert.isFalse(yield* fs.exists(halfDone));
    assert.isFalse(yield* fs.exists(merged));
    for (const target of [dirty, unmerged, plain]) assert.isTrue(yield* fs.exists(target), target);

    const outside = yield* removeWorktrees({ ...input, path: Option.some(repo), yes: true });
    assert.deepStrictEqual(outside, [
      { path: repo, outcome: "skipped", reason: "outside the worktrees folder" },
    ]);
    assert.isTrue(yield* fs.exists(path.join(repo, "tracked.txt")));
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
