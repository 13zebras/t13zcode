import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";

import { makeGitExecute, removeWorktreeCompletely } from "./worktreeRemoval.ts";

// The owner's git config must not reach the fixtures (signing, hooks, default branch).
const GIT_ENV = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };

/** A repository, a worktrees root, and a project folder in it, all in a fresh temp folder. */
const fixture = Effect.fn(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const baseExecute = yield* makeGitExecute;
  const execute: typeof baseExecute = (input) =>
    baseExecute({ ...input, env: { ...input.env, ...GIT_ENV } });
  const tmp = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "t13z-wt-" }));
  const git = (cwd: string, ...args: string[]) =>
    execute({ operation: "test", cwd, args }).pipe(Effect.map((result) => result.stdout));
  const repo = path.join(tmp, "repo");
  const root = path.join(tmp, "worktrees");
  const project = path.join(root, "repo");
  yield* fs.makeDirectory(repo, { recursive: true });
  yield* fs.makeDirectory(project, { recursive: true });
  yield* git(repo, "init", "-q", "-b", "main");
  yield* fs.writeFileString(path.join(repo, ".gitignore"), "node_modules\n.DS_Store\n");
  yield* fs.writeFileString(path.join(repo, "tracked.txt"), "tracked\n");
  yield* git(repo, "add", ".");
  yield* git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init");

  const addWorktree = Effect.fn(function* (name: string, folder = project) {
    const worktree = path.join(folder, name);
    yield* git(repo, "worktree", "add", "-q", "-b", name, worktree);
    // Ignored junk like a real checkout's dependencies.
    yield* fs.makeDirectory(path.join(worktree, "node_modules/.pnpm/pkg"), { recursive: true });
    yield* fs.writeFileString(path.join(worktree, "node_modules/.pnpm/pkg/index.js"), "x\n");
    return worktree;
  });
  const recordOf = (worktree: string) =>
    git(worktree, "rev-parse", "--absolute-git-dir").pipe(Effect.map((out) => out.trim()));
  const listed = (worktree: string) =>
    git(repo, "worktree", "list", "--porcelain").pipe(
      Effect.map((out) => out.includes(`worktree ${worktree}\n`)),
    );
  const remove = (
    worktreePath: string,
    options: { readonly force?: boolean; readonly fileSystem?: FileSystem.FileSystem } = {},
  ) =>
    removeWorktreeCompletely({
      operation: "test",
      cwd: repo,
      worktreePath,
      force: options.force ?? false,
      execute,
      run: (args, cwd) => execute({ operation: "test", cwd, args }),
      worktreesRoots: [root],
      wait: Schedule.forever,
    }).pipe(Effect.provideService(FileSystem.FileSystem, options.fileSystem ?? fs));

  /**
   * Stands in for Finder writing `.DS_Store` while a tree is deleted: the first `faults` deletes
   * of the worktree or its `node_modules` delete, then a file reappears and the delete fails.
   */
  const writerDuringDelete = (worktree: string, faults: number) => {
    let left = faults;
    return FileSystem.FileSystem.of({
      ...fs,
      remove: (target, options) =>
        Effect.suspend(() =>
          (target === worktree || target === path.join(worktree, "node_modules")) && left > 0
            ? Effect.gen(function* () {
                left--;
                yield* fs.remove(target, options);
                yield* fs.makeDirectory(path.join(worktree, "node_modules/.pnpm"), {
                  recursive: true,
                });
                yield* fs.writeFileString(path.join(worktree, "node_modules/.pnpm/.DS_Store"), "");
                return yield* PlatformError.systemError({
                  _tag: "Unknown",
                  module: "FileSystem",
                  method: "remove",
                  description: "ENOTEMPTY: directory not empty",
                  pathOrDescriptor: target,
                });
              })
            : fs.remove(target, options),
        ),
    });
  };

  return {
    fs,
    path,
    git,
    tmp,
    repo,
    root,
    project,
    addWorktree,
    recordOf,
    listed,
    remove,
    writerDuringDelete,
  };
});

const failureDetail = <A, E>(result: Result.Result<A, E>) => {
  assert.isTrue(Result.isFailure(result));
  return Result.isFailure(result) ? String((result.failure as { detail?: string }).detail) : "";
};

describe("removeWorktreeCompletely", () => {
  it.live(
    "ends with nothing on disk when a file appears during deletion, and drops the empty project folder",
    () =>
      Effect.gen(function* () {
        const { fs, path, project, addWorktree, recordOf, listed, remove, writerDuringDelete } =
          yield* fixture();
        const worktree = yield* addWorktree("feature");
        const record = yield* recordOf(worktree);
        yield* fs.writeFileString(path.join(project, ".DS_Store"), "");

        yield* remove(worktree, { fileSystem: writerDuringDelete(worktree, 2) });

        assert.isFalse(yield* fs.exists(worktree));
        assert.isFalse(yield* fs.exists(record));
        assert.isFalse(yield* listed(worktree));
        assert.isFalse(yield* fs.exists(project));
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live("finishes a folder whose git record is gone, and a record whose folder is gone", () =>
    Effect.gen(function* () {
      const { fs, path, project, addWorktree, recordOf, listed, remove, writerDuringDelete } =
        yield* fixture();
      // The state found on 2026-11-28: git dropped its record when its delete stopped partway.
      const halfDone = yield* addWorktree("half-done");
      yield* fs.remove(yield* recordOf(halfDone), { recursive: true });
      const keep = yield* addWorktree("keep");
      yield* remove(halfDone, { fileSystem: writerDuringDelete(halfDone, 1) });
      assert.isFalse(yield* fs.exists(halfDone));

      const folderGone = yield* addWorktree("folder-gone");
      const record = yield* recordOf(folderGone);
      yield* fs.remove(folderGone, { recursive: true });
      yield* remove(folderGone);
      assert.isFalse(yield* fs.exists(record));
      assert.isFalse(yield* listed(folderGone));

      // Another worktree is still in the project folder, so the folder stays.
      assert.isTrue(yield* fs.exists(path.join(keep, "tracked.txt")));
      assert.isTrue(yield* fs.exists(project));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live("refuses what is not a removable linked worktree of this repository", () =>
    Effect.gen(function* () {
      const { fs, path, git, tmp, repo, project, addWorktree, recordOf, remove } = yield* fixture();
      const dirty = yield* addWorktree("dirty");
      yield* fs.writeFileString(path.join(dirty, "tracked.txt"), "uncommitted work\n");
      const outside = yield* addWorktree("outside", tmp);
      yield* fs.remove(yield* recordOf(outside), { recursive: true });
      const other = path.join(tmp, "other");
      yield* fs.makeDirectory(other);
      yield* git(other, "init", "-q", "-b", "main");
      yield* git(
        other,
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@t",
        "commit",
        "-q",
        "--allow-empty",
        "-m",
        "x",
      );
      const foreign = path.join(project, "foreign");
      yield* git(other, "worktree", "add", "-q", "-b", "foreign", foreign);
      const plain = path.join(project, "plain");
      yield* fs.makeDirectory(plain);

      for (const [target, expected] of [
        [repo, "is a main working tree"],
        [outside, "not a working tree"],
        [foreign, "not a working tree of this repository"],
        [plain, "not a working tree of this repository"],
        [dirty, "contains modified or untracked files"],
      ] as const) {
        assert.include(failureDetail(yield* Effect.result(remove(target))), expected, target);
        assert.isTrue(yield* fs.exists(target), target);
      }
      assert.equal(yield* fs.readFileString(path.join(dirty, "tracked.txt")), "uncommitted work\n");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live("reports what is left after the last try, and a later removal finishes it", () =>
    Effect.gen(function* () {
      const { fs, addWorktree, listed, remove, writerDuringDelete } = yield* fixture();
      const worktree = yield* addWorktree("stuck");

      const detail = failureDetail(
        yield* Effect.result(remove(worktree, { fileSystem: writerDuringDelete(worktree, 100) })),
      );
      assert.include(detail, `failed to delete '${worktree}' after 6 tries`);
      assert.match(detail, /still there: .*node_modules\/\.pnpm\/\.DS_Store/);
      assert.include(detail, "removing it again finishes the folder");
      assert.isFalse(yield* listed(worktree));

      yield* remove(worktree);
      assert.isFalse(yield* fs.exists(worktree));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
