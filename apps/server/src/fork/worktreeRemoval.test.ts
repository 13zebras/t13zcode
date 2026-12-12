import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as Result from "effect/Result";
import * as Schedule from "effect/Schedule";

import { makeGitExecute, removeWorktreeCompletely } from "./worktreeRemoval.ts";

/** A repository, a worktrees root, and a project folder in it, all in a fresh temp folder. */
const fixture = Effect.fn(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const tmp = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "t13z-wt-" }));
  // The owner's git config must not reach the fixtures (signing, hooks, default branch), and git
  // must never walk up out of the temp folder into a real repository.
  const gitEnv = {
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CEILING_DIRECTORIES: tmp,
  };
  const baseExecute = yield* makeGitExecute;
  const execute: typeof baseExecute = (input) =>
    baseExecute({ ...input, env: { ...input.env, ...gitEnv } });
  const git = (cwd: string, ...args: string[]) =>
    execute({ operation: "test", cwd, args }).pipe(Effect.map((result) => result.stdout));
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
  const root = path.join(tmp, "worktrees");
  const project = path.join(root, "repo");
  yield* fs.makeDirectory(repo, { recursive: true });
  yield* fs.makeDirectory(project, { recursive: true });
  yield* git(repo, "init", "-q", "-b", "main");
  yield* fs.writeFileString(path.join(repo, ".gitignore"), "node_modules\n.DS_Store\n");
  yield* fs.writeFileString(path.join(repo, "tracked.txt"), "tracked\n");
  yield* git(repo, "add", ".");
  yield* commit(repo, "init");

  const addWorktree = Effect.fn(function* (name: string, folder = project) {
    const worktree = path.join(folder, name);
    yield* git(repo, "worktree", "add", "-q", "-b", name, worktree);
    // Ignored junk like a real checkout's dependencies.
    yield* fs.makeDirectory(path.join(worktree, "node_modules/.pnpm/pkg"), { recursive: true });
    yield* fs.writeFileString(path.join(worktree, "node_modules/.pnpm/pkg/index.js"), "x\n");
    return worktree;
  });
  const edit = (worktree: string) =>
    fs.writeFileString(path.join(worktree, "tracked.txt"), "uncommitted work\n");
  const edited = (worktree: string) =>
    fs
      .readFileString(path.join(worktree, "tracked.txt"))
      .pipe(Effect.map((text) => text === "uncommitted work\n"));
  const recordsDir = path.join(repo, ".git", "worktrees");
  // Refuses anything outside this fixture's records, so a test never deletes a path git computed.
  const recordOf = (worktree: string) =>
    git(worktree, "rev-parse", "--absolute-git-dir").pipe(
      Effect.map((out) => out.trim()),
      Effect.tap((record) =>
        Effect.sync(() =>
          assert.isTrue(record.startsWith(`${recordsDir}${path.sep}`), `record ${record}`),
        ),
      ),
    );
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
  const refusal = (
    worktreePath: string,
    options: { readonly force?: boolean; readonly fileSystem?: FileSystem.FileSystem } = {},
  ) => Effect.result(remove(worktreePath, options)).pipe(Effect.map(failureDetail));

  /**
   * Stands in for Finder writing `.DS_Store` while a tree is deleted: the first `faults` deletes
   * of the worktree folder delete it, then a file reappears and the delete fails. Upstream's
   * removal deletes the contents in a child process, so it also gets a file written in right after
   * its `.git` file goes, which keeps the folder from being emptied.
   */
  const writerDuringDelete = (worktree: string, faults: number) => {
    let left = faults;
    return FileSystem.FileSystem.of({
      ...fs,
      remove: (target, options) =>
        Effect.suspend(() =>
          target === path.join(worktree, ".git") && left > 0
            ? Effect.gen(function* () {
                left--;
                yield* fs.remove(target, options);
                yield* fs.makeDirectory(path.join(worktree, "node_modules/.pnpm"), {
                  recursive: true,
                });
                yield* fs.writeFileString(path.join(worktree, "node_modules/.pnpm/.DS_Store"), "");
              })
            : target === worktree && left > 0
              ? Effect.gen(function* () {
                  left--;
                  yield* fs.remove(target, options);
                  yield* fs.makeDirectory(path.join(worktree, "node_modules/.pnpm"), {
                    recursive: true,
                  });
                  yield* fs.writeFileString(
                    path.join(worktree, "node_modules/.pnpm/.DS_Store"),
                    "",
                  );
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
    commit,
    tmp,
    repo,
    project,
    addWorktree,
    edit,
    edited,
    recordOf,
    listed,
    remove,
    refusal,
    writerDuringDelete,
  };
});

const failureDetail = <A, E>(result: Result.Result<A, E>) => {
  assert.isTrue(Result.isFailure(result), "expected a refusal");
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

  it.live("keeps the empty folder around a worktree nested in a task folder", () =>
    Effect.gen(function* () {
      const { fs, path, project, addWorktree, remove } = yield* fixture();
      const nested = path.join(project, "feature-task", "tools");
      yield* fs.makeDirectory(nested, { recursive: true });
      const worktree = yield* addWorktree("web", nested);

      yield* remove(worktree);

      assert.isFalse(yield* fs.exists(worktree));
      assert.isTrue(yield* fs.exists(nested));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live("deletes a folder whose git record is gone only with force", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const { fs, path, git, tmp, project } = f;
      const keep = yield* f.addWorktree("keep");

      // The state found on 2026-11-28: git dropped its record when its delete stopped partway.
      const halfDone = yield* f.addWorktree("half-done");
      yield* f.edit(halfDone);
      yield* fs.remove(yield* f.recordOf(halfDone), { recursive: true });
      // A worktree made elsewhere, moved in, then pruned: `git worktree repair` could recover it.
      const elsewhere = yield* f.addWorktree("moved", tmp);
      yield* f.edit(elsewhere);
      const moved = path.join(project, "moved");
      yield* fs.rename(elsewhere, moved);
      yield* git(f.repo, "worktree", "prune");

      for (const target of [halfDone, moved]) {
        const detail = yield* f.refusal(target);
        assert.include(detail, "git can't tell whether it holds uncommitted work", target);
        assert.include(detail, `removeWorktrees.ts --repo '${f.repo}'`, target);
        assert.isTrue(yield* f.edited(target), target);
      }
      yield* f.remove(halfDone, { force: true, fileSystem: f.writerDuringDelete(halfDone, 1) });
      yield* f.remove(moved, { force: true });
      assert.isFalse(yield* fs.exists(halfDone));
      assert.isFalse(yield* fs.exists(moved));

      // Another worktree is still in the project folder, so the folder stays.
      assert.isTrue(yield* fs.exists(path.join(keep, "tracked.txt")));
      assert.isTrue(yield* fs.exists(project));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live("refuses a copy of a live worktree even with force", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const live = yield* f.addWorktree("live");
      yield* f.edit(live);
      const copy = f.path.join(f.project, "copy");
      yield* f.fs.copy(live, copy);

      for (const force of [false, true])
        assert.include(yield* f.refusal(copy, { force }), "not a working tree of this repository");
      assert.isTrue(yield* f.edited(copy));
      assert.isTrue(yield* f.edited(live));
      assert.isTrue(yield* f.listed(live));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live("removes a registered worktree without .git only with force, and never when locked", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const { fs, path, git, repo } = f;
      const bare = yield* f.addWorktree("bare");
      const bareRecord = yield* f.recordOf(bare);
      yield* f.edit(bare);
      yield* fs.remove(path.join(bare, ".git"));
      const locked = yield* f.addWorktree("locked");
      const lockedRecord = yield* f.recordOf(locked);
      yield* git(repo, "worktree", "lock", locked);
      yield* fs.remove(path.join(locked, ".git"));

      assert.include(yield* f.refusal(bare), "is listed by git but has no .git");
      assert.isTrue(yield* f.edited(bare));
      assert.include(yield* f.refusal(locked, { force: true }), "is locked");
      assert.isTrue(yield* fs.exists(path.join(locked, "tracked.txt")));
      assert.isTrue(yield* fs.exists(lockedRecord));

      yield* f.remove(bare, { force: true });
      assert.isFalse(yield* fs.exists(bare));
      assert.isFalse(yield* fs.exists(bareRecord));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live("removes a record whose folder is gone", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const folderGone = yield* f.addWorktree("folder-gone");
      const record = yield* f.recordOf(folderGone);
      yield* f.fs.remove(folderGone, { recursive: true });
      yield* f.remove(folderGone);
      assert.isFalse(yield* f.fs.exists(record));
      assert.isFalse(yield* f.listed(folderGone));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live("refuses what is not a removable linked worktree of this repository", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const { fs, path, git, tmp, repo, project } = f;
      const dirty = yield* f.addWorktree("dirty");
      yield* f.edit(dirty);
      const outside = yield* f.addWorktree("outside", tmp);
      yield* fs.remove(yield* f.recordOf(outside), { recursive: true });
      const other = path.join(tmp, "other");
      yield* fs.makeDirectory(other);
      yield* git(other, "init", "-q", "-b", "main");
      yield* f.commit(other, "x");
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
        assert.include(yield* f.refusal(target), expected, target);
        assert.isTrue(yield* fs.exists(target), target);
      }
      assert.isTrue(yield* f.edited(dirty));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.live("keeps git's record after the last try, so only a forced removal finishes it", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const worktree = yield* f.addWorktree("stuck");
      const record = yield* f.recordOf(worktree);

      // Upstream deletes in a child process now, which the fake file system cannot reach, so
      // a folder it cannot move out of (read-only) stands in for a delete that keeps failing.
      const pnpm = f.path.join(worktree, "node_modules/.pnpm");
      yield* f.fs.chmod(pnpm, 0o555);
      const detail = yield* f.refusal(worktree);
      yield* f.fs.chmod(pnpm, 0o755);
      assert.include(detail, `failed to delete '${worktree}' after 6 tries`);
      assert.match(detail, /still there: .*node_modules\/\.pnpm\/pkg\/index\.js/);
      assert.include(detail, "Git still lists it");
      assert.include(detail, `--path '${worktree}' --yes --force`);
      assert.isTrue(yield* f.listed(worktree));
      assert.isTrue(yield* f.fs.exists(record));

      // Upstream's removal leaves the folder whole when it stops, so nothing was lost.
      assert.isTrue(yield* f.fs.exists(f.path.join(worktree, "tracked.txt")));
      yield* f.remove(worktree, { force: true });
      assert.isFalse(yield* f.fs.exists(worktree));
      assert.isFalse(yield* f.listed(worktree));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
