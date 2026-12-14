import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import type * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import {
  delegatedTaskChildWorkspace,
  resolveDelegatedWorktreeStrategy,
} from "./delegatedWorktree.ts";

function fakeGitDriver(input: {
  readonly worktrees: ReadonlyArray<string>;
  readonly branchByPath: Readonly<Record<string, string | null>>;
}): GitVcsDriver.GitVcsDriver["Service"] {
  return {
    listWorktreePaths: () => Effect.succeed(input.worktrees),
    readCurrentBranch: (cwd: string) => Effect.succeed(input.branchByPath[cwd] ?? null),
  } as unknown as GitVcsDriver.GitVcsDriver["Service"];
}

describe("resolveDelegatedWorktreeStrategy", () => {
  it.effect("resolves a registered project worktree and normalizes symlinks", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-delegated-wt-" });
      const repo = path.join(root, "repo");
      const wt1 = path.join(root, "wt-1");
      const alias = path.join(root, "wt-alias");
      for (const dir of [repo, wt1]) {
        yield* fs.makeDirectory(dir, { recursive: true });
      }
      yield* fs.symlink(wt1, alias);

      const gitDriver = fakeGitDriver({
        worktrees: [repo, wt1],
        branchByPath: { [repo]: "main", [wt1]: "feat/lesson-tutor" },
      });

      const direct = yield* resolveDelegatedWorktreeStrategy({
        request: { worktreePath: wt1 },
        isRetry: false,
        loadProject: () => Effect.succeed({ workspaceRoot: repo }),
        gitDriver,
      });
      expect(direct).toEqual({
        workspaceStrategy: {
          type: "existing_worktree",
          worktreePath: wt1,
          branch: "feat/lesson-tutor",
        },
        cwd: wt1,
      });

      const viaAlias = yield* resolveDelegatedWorktreeStrategy({
        request: { worktreePath: alias, isolation: "shared" },
        isRetry: false,
        loadProject: () => Effect.succeed({ workspaceRoot: repo }),
        gitDriver,
      });
      expect(viaAlias).toEqual({
        workspaceStrategy: {
          type: "existing_worktree",
          worktreePath: wt1,
          branch: "feat/lesson-tutor",
        },
        cwd: wt1,
      });

      const mainCheckout = yield* resolveDelegatedWorktreeStrategy({
        request: { worktreePath: repo },
        isRetry: false,
        loadProject: () => Effect.succeed({ workspaceRoot: repo }),
        gitDriver,
      });
      expect(mainCheckout).toEqual({
        workspaceStrategy: { type: "root", branch: "main" },
        cwd: repo,
      });
    }).pipe(Effect.provide(NodeServices.layer)),
  );

  it.effect("rejects unregistered paths and conflicting isolation:'worktree'", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-delegated-wt-err-" });
      const repo = path.join(root, "repo");
      const outside = path.join(root, "outside");
      for (const dir of [repo, outside]) {
        yield* fs.makeDirectory(dir, { recursive: true });
      }
      const gitDriver = fakeGitDriver({ worktrees: [repo], branchByPath: { [repo]: "main" } });

      const conflict = yield* resolveDelegatedWorktreeStrategy({
        request: { worktreePath: repo, isolation: "worktree" },
        isRetry: false,
        loadProject: () => Effect.succeed({ workspaceRoot: repo }),
        gitDriver,
      }).pipe(Effect.flip);
      expect(conflict.code).toBe("invalid_request");

      const rejected = yield* resolveDelegatedWorktreeStrategy({
        request: { worktreePath: outside },
        isRetry: false,
        loadProject: () => Effect.succeed({ workspaceRoot: repo }),
        gitDriver,
      }).pipe(Effect.flip);
      expect(rejected.code).toBe("invalid_request");
    }).pipe(Effect.provide(NodeServices.layer)),
  );
});

describe("delegatedTaskChildWorkspace", () => {
  it("starts existing_worktree and root immediately without deferring worktree creation", () => {
    expect(delegatedTaskChildWorkspace(undefined)).toEqual({
      threadFields: {},
      deferStart: false,
    });
    expect(
      delegatedTaskChildWorkspace({
        type: "existing_worktree",
        worktreePath: "/wt/1",
        branch: "feat/x",
      }),
    ).toEqual({
      threadFields: { worktreePath: "/wt/1", branch: "feat/x" },
      deferStart: false,
    });
    expect(delegatedTaskChildWorkspace({ type: "root", branch: "main" })).toEqual({
      threadFields: { worktreePath: null, branch: "main" },
      deferStart: false,
    });
    expect(delegatedTaskChildWorkspace({ type: "worktree", baseRef: "HEAD" })).toEqual({
      threadFields: { worktreePath: null, branch: null },
      deferStart: true,
    });
  });
});
