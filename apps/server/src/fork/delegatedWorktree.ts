import type { OrchestrationV2ThreadLaunchWorkspaceStrategy } from "@t3tools/contracts/orchestrationV2";
import {
  OrchestratorMcpFailure,
  type OrchestratorMcpDelegateTaskInput,
} from "@t3tools/contracts/orchestratorMcp";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import type * as GitVcsDriver from "../vcs/GitVcsDriver.ts";

/** `worktreePath` names an existing checkout, so it cannot be combined with a new one. */
export const refuseWorktreePathWithNewWorktree = Effect.fn(
  "delegatedWorktree.refuseWorktreePathWithNewWorktree",
)(function* (request: Pick<OrchestratorMcpDelegateTaskInput, "isolation" | "worktreePath">) {
  if (request.worktreePath === undefined || request.isolation !== "worktree") return;
  return yield* new OrchestratorMcpFailure({
    code: "invalid_request",
    message:
      'Cannot combine worktreePath with isolation "worktree". Omit isolation or use "shared" to run in an existing worktree.',
  });
});

/**
 * Validates and resolves a `delegate_task` `worktreePath` against the project's registered git
 * worktrees so callers can start a child (e.g., a reviewer) directly inside an existing checkout
 * without opening arbitrary host directories or re-running worktree setup scripts.
 */
export const resolveDelegatedWorktreeStrategy = Effect.fn(
  "delegatedWorktree.resolveDelegatedWorktreeStrategy",
)(function* (input: {
  readonly request: Pick<OrchestratorMcpDelegateTaskInput, "isolation" | "worktreePath">;
  readonly isRetry: boolean;
  readonly loadProject: () => Effect.Effect<
    { readonly workspaceRoot: string },
    OrchestratorMcpFailure
  >;
  readonly gitDriver: GitVcsDriver.GitVcsDriver["Service"];
}): Effect.fn.Return<
  | {
      readonly workspaceStrategy: OrchestrationV2ThreadLaunchWorkspaceStrategy;
      readonly cwd: string;
    }
  | undefined,
  OrchestratorMcpFailure
> {
  const { request } = input;
  yield* refuseWorktreePathWithNewWorktree(request);
  if (request.worktreePath === undefined) return undefined;
  if (input.isRetry) return undefined;

  const project = yield* input.loadProject();
  const fsOption = yield* Effect.serviceOption(FileSystem.FileSystem);
  const pathOption = yield* Effect.serviceOption(Path.Path);

  const normalize = (target: string): Effect.Effect<string | null> => {
    const resolved = Option.isSome(pathOption) ? pathOption.value.resolve(target) : target;
    if (Option.isNone(fsOption)) return Effect.succeed(resolved);
    return fsOption.value.realPath(resolved).pipe(Effect.orElseSucceed(() => null));
  };

  const registered = yield* input.gitDriver
    .listWorktreePaths(project.workspaceRoot)
    .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []));
  const requested = yield* normalize(request.worktreePath);
  let matched: string | undefined;
  if (requested !== null) {
    for (const candidate of registered) {
      if ((yield* normalize(candidate)) === requested) {
        matched = candidate;
        break;
      }
    }
  }
  if (matched === undefined) {
    return yield* new OrchestratorMcpFailure({
      code: "invalid_request",
      message:
        "worktreePath must be one of the project's git worktrees. t3_worktree_list shows them.",
    });
  }

  const branch = yield* input.gitDriver
    .readCurrentBranch(matched)
    .pipe(Effect.orElseSucceed(() => null));
  const realRoot = yield* normalize(project.workspaceRoot);
  const realMatched = yield* normalize(matched);
  const workspaceStrategy: OrchestrationV2ThreadLaunchWorkspaceStrategy =
    realRoot !== null && realMatched === realRoot
      ? { type: "root", ...(branch === null ? {} : { branch }) }
      : {
          type: "existing_worktree",
          worktreePath: matched,
          ...(branch === null ? {} : { branch }),
        };
  return { workspaceStrategy, cwd: matched };
});

/**
 * Resolves how `delegated_task.request` initializes the child thread's workspace and whether the
 * first run defers start for asynchronous worktree creation.
 */
export function delegatedTaskChildWorkspace(
  workspaceStrategy: OrchestrationV2ThreadLaunchWorkspaceStrategy | undefined,
): {
  readonly threadFields:
    | { readonly branch: string | null; readonly worktreePath: string | null }
    | Record<string, never>;
  readonly deferStart: boolean;
} {
  if (workspaceStrategy === undefined) {
    return { threadFields: {}, deferStart: false };
  }
  if (workspaceStrategy.type === "existing_worktree") {
    return {
      threadFields: {
        branch: workspaceStrategy.branch ?? null,
        worktreePath: workspaceStrategy.worktreePath,
      },
      deferStart: false,
    };
  }
  if (workspaceStrategy.type === "root") {
    return {
      threadFields: {
        branch: workspaceStrategy.branch ?? null,
        worktreePath: null,
      },
      deferStart: false,
    };
  }
  return {
    threadFields: { branch: null, worktreePath: null },
    deferStart: true,
  };
}
