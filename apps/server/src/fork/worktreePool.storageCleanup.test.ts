import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  DEFAULT_SERVER_SETTINGS,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type OrchestrationV2ServerCommand,
  type OrchestrationV2ThreadShell,
  type ServerSettings,
} from "@t3tools/contracts";
import { describe, expect, it } from "@effect/vitest";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";
import * as Stream from "effect/Stream";
import { TestClock } from "effect/testing";

import * as ServerConfig from "../config.ts";
import * as GitManager from "../git/GitManager.ts";
import * as GitWorkflowService from "../git/GitWorkflowService.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as PendingSettleScripts from "../orchestration-v2/PendingSettleScripts.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ProjectStore from "../orchestration-v2/ProjectStore.ts";
import * as ProviderSessionManager from "../orchestration-v2/ProviderSessionManager.ts";
import * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";
import { ServerActivation } from "../serverActivation.ts";
import * as Settings from "../serverSettings.ts";
import * as StorageCleanup from "../storageCleanup.ts";
import * as TerminalManager from "../terminal/Manager.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as TaskFolders from "../workspace/TaskFolders.ts";

const NOW_MS = Date.parse("2026-06-10T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1_000;
const at = (offsetMs: number) => DateTime.makeUnsafe(NOW_MS + offsetMs);

const shell = (overrides: Partial<OrchestrationV2ThreadShell>): OrchestrationV2ThreadShell => ({
  id: ThreadId.make("thread-1"),
  projectId: ProjectId.make("project-1"),
  title: "Thread",
  providerInstanceId: ProviderInstanceId.make("codex"),
  modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt-5.4" },
  runtimeMode: "full-access",
  interactionMode: "default",
  worktreePath: null,
  activeProviderThreadId: null,
  lineage: {
    rootThreadId: ThreadId.make("thread-1"),
    parentThreadId: null,
    relationshipToParent: null,
  },
  forkedFrom: null,
  createdBy: "user",
  creationSource: "web",
  activeRunId: null,
  latestVisibleMessage: null,
  hasActionableProposedPlan: false,
  itemCount: 0,
  visibleItemCount: 0,
  lastVisitedAt: null,
  deletedAt: null,
  branch: null,
  linkedPullRequest: null,
  status: "idle",
  activityRunStatus: null,
  pendingRuntimeRequest: null,
  pendingBackgroundTasks: [],
  latestRunId: null,
  latestRunRequestedAt: null,
  latestRunStartedAt: null,
  latestRunCompletedAt: null,
  latestUserMessageAt: null,
  createdAt: at(-30 * DAY_MS),
  updatedAt: at(-10 * DAY_MS),
  archivedAt: null,
  settledOverride: null,
  settledAt: null,
  snoozedUntil: null,
  snoozedAt: null,
  pinnedAt: null,
  ...overrides,
});

/** Slots 1 and 2 of a repository's pool, and storage cleanup with every service it reads stubbed. */
const fixture = Effect.fn(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;
  const git = yield* GitVcsDriver.GitVcsDriver;
  const tmp = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "pool-cleanup-" }));
  const command = (cwd: string, ...args: string[]) =>
    git
      .execute({ operation: "pool-cleanup-test", cwd, args })
      .pipe(Effect.map((result) => result.stdout.trim()));
  const repo = path.join(tmp, "repo");
  yield* fs.makeDirectory(repo);
  yield* command(repo, "init", "-q", "-b", "main");
  yield* command(repo, "config", "user.email", "cleanup@example.test");
  yield* command(repo, "config", "user.name", "Cleanup test");
  yield* command(repo, "config", "commit.gpgsign", "false");
  yield* fs.writeFileString(path.join(repo, "tracked.txt"), "original\n");
  yield* fs.writeFileString(path.join(repo, ".gitignore"), "node_modules/\n");
  yield* command(repo, "add", ".");
  yield* command(repo, "commit", "-q", "-m", "initial");
  const projectDir = path.join(yield* fs.realPath(config.worktreesDir), "repo");
  const addSlot = Effect.fn(function* (number: number, branch: string) {
    const slot = path.join(projectDir, String(number));
    yield* fs.makeDirectory(projectDir, { recursive: true });
    yield* command(repo, "worktree", "add", "-q", "-b", branch, slot);
    yield* fs.makeDirectory(path.join(slot, "node_modules/pkg"), { recursive: true });
    yield* fs.writeFileString(path.join(slot, "node_modules/pkg/index.js"), "x\n");
    return slot;
  });
  const isFree = (slot: string) =>
    command(slot, "rev-parse", "--absolute-git-dir").pipe(
      Effect.flatMap((record) => fs.exists(path.join(record, "t13z-pool-free"))),
    );

  let threads: OrchestrationV2ThreadShell[] = [];
  let deletedThreads: OrchestrationV2ThreadShell[] = [];
  let settings: ServerSettings = {
    ...DEFAULT_SERVER_SETTINGS,
    storageCleanup: {
      ...DEFAULT_SERVER_SETTINGS.storageCleanup,
      worktreeAfterDays: 8,
      worktreeOnDelete: true,
      worktreeKeepWhen: "tracked-changes",
    },
  };
  const dispatched: OrchestrationV2ServerCommand[] = [];
  const sql = ((strings: TemplateStringsArray) =>
    Effect.sync(() => {
      const query = strings.join("");
      if (query.includes("retained_checkpoint_threads")) return [];
      if (query.includes("deleted_at IS NOT NULL"))
        return deletedThreads.map((thread) => ({
          payload_json: JSON.stringify(thread),
          workspaceRoot: repo,
        }));
      if (query.includes('AS "worktreePath"'))
        return [...threads, ...deletedThreads].flatMap((thread) =>
          thread.worktreePath === null ? [] : [{ worktreePath: thread.worktreePath }],
        );
      return [];
    })) as unknown as SqlClient.SqlClient;
  const context = yield* Layer.build(StorageCleanup.layer).pipe(
    Effect.provideService(Settings.ServerSettingsService, {
      getSettings: Effect.sync(() => settings),
      subscribeChanges: Effect.succeed(Stream.empty),
    } as unknown as Settings.ServerSettingsService["Service"]),
    Effect.provideService(ProjectStore.ProjectStoreV2, {
      list: () => Effect.succeed([{ workspaceRoot: repo }]),
      listShells: () => Effect.succeed([{ id: ProjectId.make("project-1"), workspaceRoot: repo }]),
    } as unknown as ProjectStore.ProjectStoreV2["Service"]),
    Effect.provideService(ProjectionStore.ProjectionStoreV2, {
      getShellSnapshot: () => Effect.sync(() => ({ threads, archivedThreads: [] })),
      getThreadWorktreePaths: () =>
        Effect.sync(() =>
          threads.flatMap((thread) =>
            thread.worktreePath === null
              ? []
              : [{ threadId: thread.id, worktreePath: thread.worktreePath }],
          ),
        ),
      getThreadShell: (threadId: ThreadId) =>
        Effect.sync(() => threads.find((thread) => thread.id === threadId) ?? null),
    } as unknown as ProjectionStore.ProjectionStoreV2["Service"]),
    Effect.provideService(ThreadManagement.ThreadManagementService, {
      getShellSnapshot: () => Effect.sync(() => ({ threads, archivedThreads: [] })),
      dispatch: () => Effect.succeed({ sequence: 0, storedEvents: [] }),
    } as unknown as ThreadManagement.ThreadManagementService["Service"]),
    Effect.provideService(GitWorkflowService.GitWorkflowService, {
      currentBranch: (cwd: string) =>
        command(cwd, "branch", "--show-current").pipe(Effect.map((branch) => branch || null)),
    } as unknown as GitWorkflowService.GitWorkflowService["Service"]),
    Effect.provideService(ProviderSessionManager.ProviderSessionManagerV2, {
      isLive: () => Effect.succeed(false),
    } as unknown as ProviderSessionManager.ProviderSessionManagerV2["Service"]),
    Effect.provideService(Orchestrator.OrchestratorV2, {
      streamDomainEvents: Stream.empty,
      dispatch: (command: OrchestrationV2ServerCommand) =>
        Effect.sync(() => {
          dispatched.push(command);
          return { sequence: 0, storedEvents: [] };
        }),
    } as unknown as Orchestrator.OrchestratorV2["Service"]),
    Effect.provideService(SqlClient.SqlClient, sql),
    Effect.provideService(GitManager.GitManager, {
      invalidateStatus: () => Effect.void,
      branchPullRequest: () => Effect.succeed(null),
    } as unknown as GitManager.GitManager["Service"]),
    Effect.provideService(TerminalManager.TerminalManager, {
      subscribeMetadata: () => Effect.succeed(() => {}),
      listMetadata: Effect.succeed([]),
    } as unknown as TerminalManager.TerminalManager["Service"]),
    Effect.provideService(PendingSettleScripts.PendingSettleScripts, {
      has: () => false,
      track: () => (effect) => effect,
      unstarted: [],
      enqueue: () => Effect.void,
      settle: () => Effect.void,
    }),
    Effect.provideService(ServerActivation, Effect.never),
    Effect.provideService(TaskFolders.TaskFolders, {
      find: () => Effect.succeed(null),
      remove: () => Effect.succeed({ removed: [], kept: [] }),
    } as unknown as TaskFolders.TaskFolders["Service"]),
  );
  const service = Context.get(context, StorageCleanup.StorageCleanup);
  return {
    fs,
    path,
    command,
    projectDir,
    addSlot,
    isFree,
    dispatched,
    runNow: service.runNow,
    setThreads: (next: OrchestrationV2ThreadShell[]) => {
      threads = next;
    },
    setDeletedThreads: (next: OrchestrationV2ThreadShell[]) => {
      deletedThreads = next;
    },
    setSettings: (next: ServerSettings) => {
      settings = next;
    },
  };
});

const layer = GitVcsDriver.layer.pipe(
  Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "pool-cleanup-" })),
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
);

describe("storage cleanup with the worktree pool", () => {
  it.effect(
    "gives back an inactive thread's slot without deleting ignored files, and moves the thread off it",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW_MS);
        const f = yield* fixture();
        const slot = yield* f.addSlot(1, "feature/inactive");
        yield* f.fs.writeFileString(f.path.join(slot, "untracked.txt"), "scratch\n");
        f.setThreads([
          shell({ id: ThreadId.make("parent"), branch: "feature/inactive", worktreePath: slot }),
        ]);

        const report = yield* f.runNow;

        expect(report.entries).toMatchObject([{ path: slot, outcome: "removed" }]);
        expect(yield* f.isFree(slot)).toBe(true);
        expect(yield* f.fs.exists(f.path.join(slot, "node_modules/pkg/index.js"))).toBe(true);
        expect(yield* f.fs.exists(f.path.join(slot, "untracked.txt"))).toBe(false);
        expect(yield* f.command(slot, "branch", "--show-current")).toBe("");
        expect(yield* f.command(slot, "branch", "--list", "feature/inactive")).toContain(
          "feature/inactive",
        );
        expect(f.dispatched).toHaveLength(1);
        const [move] = f.dispatched;
        expect(move).toMatchObject({
          type: "thread.metadata.update",
          threadId: "parent",
          expectedWorktreePath: slot,
        });
        const moved = move?.type === "thread.metadata.update" ? move.worktreePath : null;
        expect(f.path.dirname(moved!)).toBe(f.projectDir);
        expect(f.path.basename(moved!)).toMatch(/^feature-inactive-[0-9a-f]{16}$/);
        expect(yield* f.fs.exists(moved!)).toBe(false);
      }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect(
    "gives back a deleted thread's slot without a move, and reports only busy slots as orphans",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(NOW_MS);
        const f = yield* fixture();
        const deleted = yield* f.addSlot(1, "feature/deleted");
        const parked = yield* f.addSlot(2, "feature/parked");
        yield* f.command(parked, "checkout", "-q", "--detach");
        const record = yield* f.command(parked, "rev-parse", "--absolute-git-dir");
        yield* f.fs.writeFileString(f.path.join(record, "t13z-pool-free"), "");
        // Older than the orphan report's grace period.
        const twoDaysAgo = DateTime.toDateUtc(DateTime.makeUnsafe(NOW_MS - 2 * DAY_MS));
        yield* f.fs.utimes(parked, twoDaysAgo, twoDaysAgo);
        // Taken by a thread that no longer points at it, with work left in it.
        const busy = yield* f.addSlot(3, "feature/busy");
        yield* f.fs.writeFileString(f.path.join(busy, "tracked.txt"), "unsaved work\n");
        yield* f.fs.utimes(busy, twoDaysAgo, twoDaysAgo);
        f.setDeletedThreads([
          shell({
            id: ThreadId.make("gone"),
            branch: "feature/deleted",
            worktreePath: deleted,
            deletedAt: at(-DAY_MS),
          }),
        ]);

        const report = yield* f.runNow;

        expect(report.entries).toMatchObject([
          { path: deleted, outcome: "removed" },
          { path: busy, outcome: "kept", reason: "No thread uses this worktree" },
        ]);
        expect(yield* f.isFree(deleted)).toBe(true);
        expect(yield* f.isFree(parked)).toBe(true);
        expect(f.dispatched).toHaveLength(0);
      }).pipe(Effect.scoped, Effect.provide(layer)),
  );
});
