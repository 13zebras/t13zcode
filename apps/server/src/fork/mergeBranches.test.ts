import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { MERGE_BRANCHES_FILE_NAME, mergedIntoBranch, readMergeBranches } from "./mergeBranches.ts";
import { makeGitExecute } from "./worktreeRemoval.ts";

const fixture = Effect.fn(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const tmp = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "t13z-mb-" }));
  const gitEnv = {
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CEILING_DIRECTORIES: tmp,
  };
  const baseExecute = yield* makeGitExecute;
  const execute: typeof baseExecute = (input) =>
    baseExecute({ ...input, env: { ...input.env, ...gitEnv } });
  const git = (cwd: string, ...args: string[]) =>
    execute({ operation: "test", cwd, args }).pipe(Effect.map((result) => result.stdout.trim()));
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
  yield* fs.makeDirectory(repo, { recursive: true });
  yield* git(repo, "init", "-q", "-b", "main");
  yield* commit(repo, "init");
  yield* git(repo, "branch", "staging");
  const worktree = path.join(tmp, "worktrees", "repo", "1");
  yield* git(repo, "worktree", "add", "-q", "-b", "feature", worktree, "staging");
  const merged = Effect.fn(function* (mergeBranch = "staging") {
    return yield* mergedIntoBranch({
      execute,
      repositoryCwd: repo,
      worktreePath: worktree,
      branch: "feature",
      headSha: yield* git(worktree, "rev-parse", "HEAD"),
      mergeBranch,
    });
  });
  return { tmp, repo, worktree, git, commit, merged };
});

describe("mergedIntoBranch", () => {
  it.effect("needs the branch's own commits to be in the merge branch", () =>
    Effect.gen(function* () {
      const { repo, worktree, git, commit, merged } = yield* fixture();
      // A new worktree with no commits of its own is not merged, even though staging contains it.
      assert.isFalse(yield* merged());
      yield* commit(worktree, "work");
      assert.isFalse(yield* merged());
      yield* git(repo, "checkout", "-q", "staging");
      yield* git(repo, "merge", "-q", "--ff-only", "feature");
      assert.isTrue(yield* merged());
      // Only the named branch counts, and a missing one never does.
      assert.isFalse(yield* merged("main"));
      assert.isFalse(yield* merged("nope"));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});

describe("readMergeBranches", () => {
  it.effect("reads project folders next to the state folder, and ignores a broken file", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const { tmp } = yield* fixture();
      const stateDir = path.join(tmp, "userdata");
      const file = path.join(tmp, MERGE_BRANCHES_FILE_NAME);
      assert.strictEqual((yield* readMergeBranches(stateDir)).size, 0);
      yield* fs.writeFileString(file, JSON.stringify({ "/a/b/../project": " staging " }));
      assert.deepStrictEqual(
        [...(yield* readMergeBranches(stateDir))],
        [["/a/project", "staging"]],
      );
      yield* fs.writeFileString(file, "{ not json");
      assert.strictEqual((yield* readMergeBranches(stateDir)).size, 0);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
