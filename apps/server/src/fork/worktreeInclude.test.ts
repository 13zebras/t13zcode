// @effect-diagnostics nodeBuiltinImport:off - tests inspect symlink targets and chmod permissions directly
import * as NodeFSP from "node:fs/promises";

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import { CheckoutCloneError } from "../vcs/CheckoutCloner.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import { copyIncluded, isIncluded, parseInclude } from "./worktreeInclude.ts";

const INCLUDE_TEXT = "# local files\nnode_modules\n.husky/_\n.env\n";

const layer = () =>
  GitVcsDriver.layer.pipe(
    Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "t13z-include-" })),
    Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  );

const fixture = Effect.fn(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const driver = yield* GitVcsDriver.GitVcsDriver;
  const tmp = yield* fs.realPath(
    yield* fs.makeTempDirectoryScoped({ prefix: "t13z-include-repo-" }),
  );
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

  yield* fs.makeDirectory(path.join(repo, "apps/web"), { recursive: true });
  yield* fs.makeDirectory(path.join(repo, ".husky"), { recursive: true });
  yield* fs.writeFileString(
    path.join(repo, ".gitignore"),
    "node_modules\n.env*\n!.env.example\ndist\n",
  );
  yield* fs.writeFileString(path.join(repo, "tracked.txt"), "tracked\n");
  yield* fs.writeFileString(path.join(repo, ".env.example"), "A=example\n");
  yield* fs.writeFileString(path.join(repo, "apps/web/package.json"), '{"name":"web"}\n');
  yield* fs.writeFileString(path.join(repo, ".husky/pre-commit"), "#!/bin/sh\n");
  yield* fs.writeFileString(path.join(repo, ".worktreeinclude"), INCLUDE_TEXT);

  yield* git(repo, "add", ".");
  yield* git(repo, "commit", "-q", "-m", "init");

  // Ignored files in the main checkout only.
  yield* fs.writeFileString(path.join(repo, ".env"), "A=1");
  yield* fs.makeDirectory(path.join(repo, "node_modules/pkg"), { recursive: true });
  yield* fs.writeFileString(
    path.join(repo, "node_modules/pkg/index.js"),
    "export const ok = true;\n",
  );
  yield* fs.makeDirectory(path.join(repo, "node_modules/.bin"), { recursive: true });
  yield* Effect.promise(() =>
    NodeFSP.symlink("../pkg/index.js", path.join(repo, "node_modules/.bin/pkg")),
  );
  yield* fs.makeDirectory(path.join(repo, "apps/web/node_modules"), { recursive: true });
  yield* Effect.promise(() =>
    NodeFSP.symlink("../../../node_modules/pkg", path.join(repo, "apps/web/node_modules/dep")),
  );
  yield* fs.makeDirectory(path.join(repo, ".husky/_"), { recursive: true });
  yield* fs.writeFileString(path.join(repo, ".husky/_/.gitignore"), "*\n");
  yield* fs.writeFileString(path.join(repo, ".husky/_/pre-commit"), "#!/bin/sh\necho hook\n");
  yield* fs.makeDirectory(path.join(repo, "dist"), { recursive: true });
  yield* fs.writeFileString(path.join(repo, "dist/out.js"), "console.log('dist');\n");

  // Untracked and not ignored.
  yield* fs.writeFileString(path.join(repo, "notes.txt"), "notes\n");

  const create = (newRefName: string) =>
    driver
      .createWorktree({ cwd: repo, refName: "main", newRefName, path: null })
      .pipe(Effect.map((result) => result.worktree.path));
  const remove = (worktreePath: string, force = false) =>
    driver.removeWorktree({ cwd: repo, path: worktreePath, force });

  const assertCopiedPaths = Effect.fn(function* (worktree: string) {
    assert.equal(yield* fs.readFileString(path.join(worktree, ".env")), "A=1");
    assert.isTrue(yield* fs.exists(path.join(worktree, "node_modules/pkg/index.js")));
    assert.isTrue(yield* fs.exists(path.join(worktree, ".husky/_/pre-commit")));

    const binStat = yield* Effect.promise(() =>
      NodeFSP.lstat(path.join(worktree, "node_modules/.bin/pkg")),
    );
    assert.isTrue(binStat.isSymbolicLink());
    assert.equal(
      yield* Effect.promise(() => NodeFSP.readlink(path.join(worktree, "node_modules/.bin/pkg"))),
      "../pkg/index.js",
    );

    const depStat = yield* Effect.promise(() =>
      NodeFSP.lstat(path.join(worktree, "apps/web/node_modules/dep")),
    );
    assert.isTrue(depStat.isSymbolicLink());
    assert.equal(
      yield* Effect.promise(() =>
        NodeFSP.readlink(path.join(worktree, "apps/web/node_modules/dep")),
      ),
      "../../../node_modules/pkg",
    );
  });

  const createBareWorktree = Effect.fn(function* (newRefName: string) {
    yield* fs.remove(path.join(repo, ".worktreeinclude"));
    const worktree = yield* create(newRefName);
    yield* fs.writeFileString(path.join(repo, ".worktreeinclude"), INCLUDE_TEXT);
    return worktree;
  });

  return {
    fs,
    path,
    driver,
    git,
    repo,
    create,
    remove,
    assertCopiedPaths,
    createBareWorktree,
  };
});

describe("worktree include file", () => {
  it.live("copies the listed ignored paths into a new worktree, keeping symlinks", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const worktree = yield* f.create("case-1");
      yield* f.assertCopiedPaths(worktree);
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("finds the main checkout when a worktree is created from a linked-worktree cwd", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const linked = yield* f.create("case-linked-source");
      yield* f.fs.writeFileString(f.path.join(linked, ".env"), "FROM_LINKED=1");

      const created = yield* f.driver.createWorktree({
        cwd: linked,
        refName: "main",
        newRefName: "case-linked-child",
        path: null,
      });

      yield* f.assertCopiedPaths(created.worktree.path);
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("copies nothing unlisted or unignored and leaves git status clean", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const worktree = yield* f.create("case-2");
      assert.isFalse(yield* f.fs.exists(f.path.join(worktree, "dist")));
      assert.isFalse(yield* f.fs.exists(f.path.join(worktree, "notes.txt")));
      assert.equal(yield* f.git(worktree, "status", "--porcelain"), "");
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("keeps existing files and folders when reusing a pool slot", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const slot = yield* f.create("case-3-first");
      yield* f.remove(slot);

      yield* f.fs.writeFileString(f.path.join(f.repo, ".env"), "A=2");
      yield* f.fs.makeDirectory(f.path.join(f.repo, "node_modules/new"), { recursive: true });
      yield* f.fs.writeFileString(f.path.join(f.repo, "node_modules/new/x.js"), "x\n");

      const reused = yield* f.create("case-3-second");
      assert.equal(reused, slot);
      assert.equal(yield* f.fs.readFileString(f.path.join(reused, ".env")), "A=1");
      assert.isFalse(yield* f.fs.exists(f.path.join(reused, "node_modules/new")));
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("copies a listed path that a reused slot lacks while leaving the rest", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const slot = yield* f.create("case-4-first");
      yield* f.remove(slot);

      yield* f.fs.writeFileString(f.path.join(f.repo, ".env"), "A=2");
      yield* f.fs.makeDirectory(f.path.join(f.repo, "node_modules/new"), { recursive: true });
      yield* f.fs.writeFileString(f.path.join(f.repo, "node_modules/new/x.js"), "x\n");
      yield* f.fs.remove(f.path.join(slot, ".env"));

      const reused = yield* f.create("case-4-second");
      assert.equal(reused, slot);
      assert.equal(yield* f.fs.readFileString(f.path.join(reused, ".env")), "A=2");
      assert.isTrue(yield* f.fs.exists(f.path.join(reused, "node_modules/pkg/index.js")));
      assert.isFalse(yield* f.fs.exists(f.path.join(reused, "node_modules/new")));
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("replaces a reused slot's node_modules when the main checkout's install is newer", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const modulesYaml = f.path.join(f.repo, "node_modules/.modules.yaml");
      yield* f.fs.writeFileString(modulesYaml, "layoutVersion: 5\n");
      const slot = yield* f.create("case-modules-first");
      yield* f.remove(slot);

      yield* f.fs.writeFileString(f.path.join(f.repo, ".env"), "A=2");
      yield* f.fs.makeDirectory(f.path.join(f.repo, "node_modules/new"), { recursive: true });
      yield* f.fs.writeFileString(f.path.join(f.repo, "node_modules/new/x.js"), "x\n");
      yield* Effect.promise(() =>
        NodeFSP.symlink(
          "../../../node_modules/new",
          f.path.join(f.repo, "apps/web/node_modules/new"),
        ),
      );
      // Seconds since the epoch: 2100-01-01, later than the slot's copy.
      yield* Effect.promise(() => NodeFSP.utimes(modulesYaml, 4_102_444_800, 4_102_444_800));

      const reused = yield* f.create("case-modules-second");
      assert.equal(reused, slot);
      assert.isTrue(yield* f.fs.exists(f.path.join(reused, "node_modules/new/x.js")));
      assert.isTrue(yield* f.fs.exists(f.path.join(reused, "node_modules/pkg/index.js")));
      const link = yield* Effect.promise(() =>
        NodeFSP.lstat(f.path.join(reused, "apps/web/node_modules/new")),
      );
      assert.isTrue(link.isSymbolicLink());
      assert.equal(yield* f.fs.readFileString(f.path.join(reused, ".env")), "A=1");

      yield* f.remove(reused);
      yield* f.fs.remove(f.path.join(slot, "node_modules/.modules.yaml"));
      yield* f.fs.makeDirectory(f.path.join(f.repo, "node_modules/third"));
      const again = yield* f.create("case-modules-third");
      assert.equal(again, slot);
      assert.isTrue(yield* f.fs.exists(f.path.join(again, "node_modules/third")));
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("copies nothing when .worktreeinclude is absent from the working folder", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      yield* f.fs.remove(f.path.join(f.repo, ".worktreeinclude"));

      const worktree = yield* f.create("case-5");
      assert.isFalse(yield* f.fs.exists(f.path.join(worktree, ".env")));
      assert.isFalse(yield* f.fs.exists(f.path.join(worktree, "node_modules")));
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("falls back to plain copy with symlinks when there is no cloner", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const worktree = yield* f.createBareWorktree("case-6");
      assert.isFalse(yield* f.fs.exists(f.path.join(worktree, ".env")));

      yield* copyIncluded({
        execute: f.driver.execute,
        clone: undefined,
        worktreePath: worktree,
      });

      yield* f.assertCopiedPaths(worktree);
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("falls back to plain copy when the cloner fails", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const worktree = yield* f.createBareWorktree("case-7");

      yield* copyIncluded({
        execute: f.driver.execute,
        clone: (source, destination) =>
          Effect.fail(new CheckoutCloneError({ source, destination, errno: 18 })),
        worktreePath: worktree,
      });

      yield* f.assertCopiedPaths(worktree);
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("continues copying remaining paths when one path cannot be copied", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const worktree = yield* f.createBareWorktree("case-8");
      const appsWeb = f.path.join(worktree, "apps/web");

      yield* Effect.promise(() => NodeFSP.chmod(appsWeb, 0o555)).pipe(
        Effect.andThen(
          copyIncluded({
            execute: f.driver.execute,
            clone: undefined,
            worktreePath: worktree,
          }),
        ),
        Effect.ensuring(Effect.promise(() => NodeFSP.chmod(appsWeb, 0o755)).pipe(Effect.ignore)),
      );

      assert.isFalse(yield* f.fs.exists(f.path.join(worktree, "apps/web/node_modules")));
      assert.equal(yield* f.fs.readFileString(f.path.join(worktree, ".env")), "A=1");
      assert.isTrue(yield* f.fs.exists(f.path.join(worktree, "node_modules/pkg/index.js")));
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live(
    "removes copied paths that are not ignored on the worktree ref while keeping self-ignored folders",
    () =>
      Effect.gen(function* () {
        const f = yield* fixture();
        // Commit a .gitignore without .env, then add .env only in the main checkout's working tree.
        yield* f.fs.writeFileString(f.path.join(f.repo, ".gitignore"), "node_modules\ndist\n");
        yield* f.git(f.repo, "add", ".gitignore");
        yield* f.git(f.repo, "commit", "-q", "-m", "drop .env from .gitignore");
        yield* f.fs.writeFileString(
          f.path.join(f.repo, ".gitignore"),
          "node_modules\n.env*\n!.env.example\ndist\n",
        );

        const worktree = yield* f.create("case-untracked-in-ref");
        assert.equal(yield* f.git(worktree, "status", "--porcelain"), "");
        assert.isFalse(yield* f.fs.exists(f.path.join(worktree, ".env")));
        assert.isTrue(yield* f.fs.exists(f.path.join(worktree, ".husky/_/pre-commit")));
        assert.isTrue(yield* f.fs.exists(f.path.join(worktree, "node_modules/pkg/index.js")));
      }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("removes a copied path whose name git would read as pathspec magic", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      yield* f.fs.writeFileString(f.path.join(f.repo, ":foo.log"), "log\n");
      yield* f.fs.writeFileString(
        f.path.join(f.repo, ".gitignore"),
        "node_modules\n.env*\n!.env.example\ndist\n:foo.log\n",
      );
      yield* f.fs.writeFileString(
        f.path.join(f.repo, ".worktreeinclude"),
        `${INCLUDE_TEXT}:foo.log\n`,
      );

      const worktree = yield* f.create("case-pathspec-magic");
      assert.equal(yield* f.git(worktree, "status", "--porcelain"), "");
      assert.isFalse(yield* f.fs.exists(f.path.join(worktree, ":foo.log")));
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("copies listed paths when the worktree .git file uses a relative gitdir", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      const worktree = yield* f.createBareWorktree("case-relative-gitdir");
      const dotGitPath = f.path.join(worktree, ".git");
      const rawDotGit = yield* f.fs.readFileString(dotGitPath);
      const absoluteGitdir = rawDotGit.match(/^gitdir: (.+)$/m)?.[1]?.trim();
      assert.isDefined(absoluteGitdir);
      const relativeGitdir = f.path.relative(worktree, absoluteGitdir!);
      assert.isFalse(f.path.isAbsolute(relativeGitdir));
      yield* f.fs.writeFileString(dotGitPath, `gitdir: ${relativeGitdir}\n`);

      yield* copyIncluded({
        execute: f.driver.execute,
        clone: undefined,
        worktreePath: worktree,
      });

      yield* f.assertCopiedPaths(worktree);
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it.live("copies nothing when passed the main checkout itself as worktreePath", () =>
    Effect.gen(function* () {
      const f = yield* fixture();
      let gitCalls = 0;

      yield* copyIncluded({
        execute: (input) => {
          gitCalls += 1;
          return f.driver.execute(input);
        },
        clone: undefined,
        worktreePath: f.repo,
      });

      assert.equal(gitCalls, 0);
      assert.equal(yield* f.fs.readFileString(f.path.join(f.repo, ".env")), "A=1");
    }).pipe(Effect.scoped, Effect.provide(layer())),
  );

  it("matches the supported subset of gitignore patterns and reports unsupported lines", () => {
    const cases: ReadonlyArray<readonly [string, string, boolean]> = [
      ["node_modules", "node_modules", true],
      ["node_modules", "apps/web/node_modules", true],
      ["node_modules/", "node_modules", true],
      [".env", "apps/web/.env", true],
      ["/.env", "apps/web/.env", false],
      ["/.env", ".env", true],
      [".env*", ".env.local", true],
      ["*.local", ".env.local", true],
      ["**/.env", "infra/relay/.env", true],
      [".husky/_", ".husky/_", true],
      [".husky/_", "packages/x/.husky/_", false],
      ["infra/relay", "infra/relay/.env", true],
      [".next/cache", ".next", false],
      [".env*\n!.env.production", ".env.production", false],
      [".env*\n!.env.production", ".env.local", true],
      ["!.env\n.env", ".env", true],
      ["# comment\n\n   \r\n", ".env", false],
    ];

    for (const [text, candidate, expected] of cases) {
      const parsed = parseInclude(text);
      assert.deepStrictEqual(parsed.unsupported, []);
      assert.equal(isIncluded(parsed.rules, candidate), expected, `${text} vs ${candidate}`);
    }

    const mixed = parseInclude(
      ["**/config/local", "a?c", "[ab]", "a/**/b", "\\#x", ".env"].join("\n"),
    );
    assert.deepStrictEqual(mixed.unsupported, ["**/config/local", "a?c", "[ab]", "a/**/b", "\\#x"]);
    assert.isTrue(isIncluded(mixed.rules, ".env"));
    assert.isFalse(isIncluded(mixed.rules, "config/local"));
    assert.isFalse(isIncluded(mixed.rules, "abc"));
  });
});
