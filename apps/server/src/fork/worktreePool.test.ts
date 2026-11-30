import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ThreadId, type OrchestrationV2ServerCommand } from "@t3tools/contracts";
import { assert, describe, it } from "@effect/vitest";
import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Result from "effect/Result";

import * as ServerConfig from "../config.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import { claimSlot, isSlot, moveThreadsOffSlot, recoverSlots } from "./worktreePool.ts";

const MARKER = "t13z-pool-free";

const layer = () =>
  GitVcsDriver.layer.pipe(
    Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "t13z-pool-" })),
    Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  );

/** A one-commit repository on `main` that ignores `node_modules`, and the driver's worktree root. */
const fixture = Effect.fn(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const driver = yield* GitVcsDriver.GitVcsDriver;
  const config = yield* ServerConfig.ServerConfig;
  const tmp = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "t13z-pool-repo-" }));
  const git = (cwd: string, ...args: string[]) =>
    driver
      .execute({ operation: "test", cwd, args, timeoutMs: 10_000 })
      .pipe(Effect.map((result) => result.stdout.trim()));
  const repo = path.join(tmp, "repo");
  yield* fs.makeDirectory(repo);
  yield* git(repo, "init", "-q", "-b", "main");
  yield* fs.writeFileString(
    path.join(repo, ".git", "config"),
    "[user]\n\temail = t@t\n\tname = t\n[commit]\n\tgpgsign = false\n[maintenance]\n\tauto = false\n",
    { flag: "a" },
  );
  yield* fs.writeFileString(path.join(repo, ".gitignore"), "node_modules\n");
  yield* fs.writeFileString(path.join(repo, "tracked.txt"), "tracked\n");
  yield* git(repo, "add", ".");
  yield* git(repo, "commit", "-q", "-m", "init");
  const projectDir = path.join(yield* fs.realPath(config.worktreesDir), "repo");
  const create = (branch: string, refName = "main") =>
    driver
      .createWorktree({ cwd: repo, refName, newRefName: branch, path: null })
      .pipe(Effect.map((result) => result.worktree.path));
  const remove = (worktreePath: string, force = false) =>
    driver.removeWorktree({ cwd: repo, path: worktreePath, force });
  const recordOf = (worktree: string) => git(worktree, "rev-parse", "--absolute-git-dir");
  const isFree = (worktree: string) =>
    recordOf(worktree).pipe(Effect.flatMap((record) => fs.exists(path.join(record, MARKER))));
  const addDependency = (worktree: string) =>
    fs
      .makeDirectory(path.join(worktree, "node_modules/pkg"), { recursive: true })
      .pipe(
        Effect.andThen(fs.writeFileString(path.join(worktree, "node_modules/pkg/index.js"), "x\n")),
      );
  return {
    fs,
    path,
    git,
    tmp,
    repo,
    root: config.worktreesDir,
    projectDir,
    create,
    remove,
    recordOf,
    isFree,
    addDependency,
  };
});

describe("worktree pool", () => {
  it.live("fills slots 1 to 5, then makes a one-off worktree", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const paths = [];
      for (let index = 1; index <= 6; index++) paths.push(yield* f.create(`feature/${index}`));

      assert.deepStrictEqual(
        paths.slice(0, 5),
        [1, 2, 3, 4, 5].map((number) => f.path.join(f.projectDir, String(number))),
      );
      assert.equal(f.path.dirname(paths[5]!), f.projectDir);
      assert.match(f.path.basename(paths[5]!), /^feature-6-[0-9a-f]{16}$/);
      assert.equal(yield* f.git(paths[2]!, "branch", "--show-current"), "feature/3");
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("reuses a given-back slot from the new start point, keeping node_modules", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const slot = yield* f.create("first");
      yield* f.addDependency(slot);
      yield* f.git(slot, "commit", "-q", "--allow-empty", "-m", "work on first");
      yield* f.git(f.repo, "commit", "-q", "--allow-empty", "-m", "main moves on");
      const main = yield* f.git(f.repo, "rev-parse", "main");

      yield* f.remove(slot);
      assert.isTrue(yield* f.fs.exists(slot));
      assert.isTrue(yield* f.isFree(slot));
      assert.equal(yield* f.git(slot, "branch", "--show-current"), "");

      const reused = yield* f.create("second");
      assert.equal(reused, slot);
      assert.isFalse(yield* f.isFree(slot));
      assert.equal(yield* f.git(slot, "branch", "--show-current"), "second");
      assert.equal(yield* f.git(slot, "rev-parse", "HEAD"), main);
      assert.isTrue(yield* f.fs.exists(f.path.join(slot, "node_modules/pkg/index.js")));
      assert.notEqual(yield* f.git(f.repo, "rev-parse", "first"), main);
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("gives two simultaneous launches different slots", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      yield* f.remove(yield* f.create("parked"));

      const paths = yield* Effect.all([f.create("left"), f.create("right")], {
        concurrency: "unbounded",
      });

      assert.deepStrictEqual(
        [...paths].sort(),
        [1, 2].map((number) => f.path.join(f.projectDir, String(number))),
      );
      const branches = yield* Effect.forEach(paths, (slot) =>
        f.git(slot, "branch", "--show-current"),
      );
      assert.deepStrictEqual([...branches].sort(), ["left", "right"]);
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("refuses to give back local changes unless forced, then keeps ignored files", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const slot = yield* f.create("dirty");
      yield* f.addDependency(slot);
      yield* f.fs.writeFileString(f.path.join(slot, "tracked.txt"), "uncommitted\n");

      const refused = yield* Effect.result(f.remove(slot));
      assert.isTrue(Result.isFailure(refused));
      assert.isFalse(yield* f.isFree(slot));
      assert.equal(yield* f.git(slot, "branch", "--show-current"), "dirty");

      yield* f.git(slot, "checkout", "--", "tracked.txt");
      yield* f.fs.writeFileString(f.path.join(slot, "untracked.txt"), "new\n");
      assert.isTrue(Result.isFailure(yield* Effect.result(f.remove(slot))));
      yield* f.fs.writeFileString(f.path.join(slot, "tracked.txt"), "uncommitted\n");

      yield* f.remove(slot, true);
      assert.isTrue(yield* f.isFree(slot));
      assert.equal(yield* f.fs.readFileString(f.path.join(slot, "tracked.txt")), "tracked\n");
      assert.isFalse(yield* f.fs.exists(f.path.join(slot, "untracked.txt")));
      assert.isTrue(yield* f.fs.exists(f.path.join(slot, "node_modules/pkg/index.js")));
      assert.equal(yield* f.git(slot, "branch", "--show-current"), "");
      assert.equal(yield* f.git(f.repo, "branch", "--list", "dirty"), "dirty");
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("checks a free slot out over files changed in it after it was given back", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const slot = yield* f.create("first");
      yield* f.addDependency(slot);
      yield* f.remove(slot);
      yield* f.fs.writeFileString(f.path.join(f.repo, "clash.txt"), "from main\n");
      yield* f.git(f.repo, "add", "clash.txt");
      yield* f.git(f.repo, "commit", "-q", "-m", "add clash.txt");
      // What a process left running in the slot, or a cancelled launch, leaves behind.
      yield* f.fs.writeFileString(f.path.join(slot, "tracked.txt"), "changed\n");
      yield* f.fs.writeFileString(f.path.join(slot, "scratch.txt"), "scratch\n");
      yield* f.fs.writeFileString(f.path.join(slot, "clash.txt"), "untracked\n");

      assert.equal(yield* f.create("second"), slot);

      assert.equal(yield* f.git(slot, "branch", "--show-current"), "second");
      assert.equal(yield* f.git(slot, "status", "--porcelain"), "");
      assert.equal(yield* f.fs.readFileString(f.path.join(slot, "tracked.txt")), "tracked\n");
      assert.equal(yield* f.fs.readFileString(f.path.join(slot, "clash.txt")), "from main\n");
      assert.isFalse(yield* f.fs.exists(f.path.join(slot, "scratch.txt")));
      assert.isTrue(yield* f.fs.exists(f.path.join(slot, "node_modules/pkg/index.js")));
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("leaves the slot of a failed launch to the next one", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const driver = yield* GitVcsDriver.GitVcsDriver;
      const first = f.path.join(f.projectDir, "1");
      const createMissing = driver
        .createWorktree({ cwd: f.repo, refName: "missing", path: null })
        .pipe(Effect.result);

      assert.isTrue(Result.isFailure(yield* Effect.result(f.create("branch", "missing"))));
      assert.isFalse(yield* f.fs.exists(first));
      assert.isTrue(Result.isFailure(yield* createMissing));
      assert.isFalse(yield* f.fs.exists(first));

      yield* f.remove(yield* f.create("parked"));
      assert.isTrue(Result.isFailure(yield* createMissing));
      assert.isTrue(yield* f.isFree(first));
      assert.equal(yield* f.create("next"), first);
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("frees a claimed slot that no live thread uses once it is clean and an hour old", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const used = yield* f.create("used");
      const dirty = yield* f.create("dirty");
      const abandoned = yield* f.create("abandoned");
      const fresh = yield* f.create("fresh");
      yield* f.fs.writeFileString(f.path.join(dirty, "untracked.txt"), "new\n");
      const old = DateTime.toDateUtc(
        DateTime.makeUnsafe((yield* Clock.currentTimeMillis) - 2 * 60 * 60 * 1_000),
      );
      for (const slot of [used, dirty, abandoned]) {
        const record = yield* f.recordOf(slot);
        yield* f.fs.utimes(record, old, old);
      }
      const recover = recoverSlots({
        roots: [f.root],
        threadPaths: [used],
        execute: (yield* GitVcsDriver.GitVcsDriver).execute,
      });

      yield* recover;

      assert.isFalse(yield* f.isFree(used));
      assert.isFalse(yield* f.isFree(dirty));
      assert.isFalse(yield* f.isFree(fresh));
      assert.isTrue(yield* f.isFree(abandoned));
      assert.equal(yield* f.git(abandoned, "branch", "--show-current"), "");
      assert.equal(yield* f.create("next"), abandoned);
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live(
    "skips another repository's slots in a shared project folder, and stays off when off",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture();
        const slot = yield* f.create("mine");
        yield* f.remove(slot);
        const other = f.path.join(f.tmp, "other", "repo");
        yield* f.fs.makeDirectory(other, { recursive: true });
        yield* f.git(other, "init", "-q", "-b", "main");

        const claimed = yield* claimSlot({
          projectDir: f.projectDir,
          commonDir: f.path.join(other, ".git"),
        });

        assert.deepStrictEqual(claimed, {
          path: f.path.join(f.projectDir, "2"),
          reused: false,
        });
        assert.isTrue(yield* f.isFree(slot));
        assert.isNull(
          yield* claimSlot({
            projectDir: f.projectDir,
            commonDir: f.path.join(f.repo, ".git"),
            enabled: false,
          }),
        );
        assert.isFalse(yield* isSlot([f.root], slot, false));
        assert.isTrue(yield* isSlot([f.root], slot));
      }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("moves every thread on a given-back slot to one new folder beside it", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const slot = f.path.join(f.projectDir, "3");
      const sent: Array<OrchestrationV2ServerCommand> = [];

      const target = yield* moveThreadsOffSlot({
        threads: [
          { id: ThreadId.make("parent"), worktreePath: slot },
          { id: ThreadId.make("child"), worktreePath: slot },
          { id: ThreadId.make("no-worktree"), worktreePath: null },
        ],
        slot,
        branch: "feature/thing",
        dispatch: (command) => Effect.sync(() => sent.push(command)),
      });

      assert.isNotNull(target);
      assert.equal(f.path.dirname(target!), f.projectDir);
      assert.match(f.path.basename(target!), /^feature-thing-[0-9a-f]{16}$/);
      assert.isFalse(yield* f.fs.exists(target!));
      assert.deepStrictEqual(
        sent.map((command) =>
          command.type === "thread.metadata.update"
            ? [command.threadId, command.worktreePath, command.expectedWorktreePath]
            : null,
        ),
        [
          ["parent", target, slot],
          ["child", target, slot],
        ],
      );
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );
});
