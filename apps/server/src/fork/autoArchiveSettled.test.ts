import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { describe, expect, it } from "@effect/vitest";
import {
  CommandId,
  EventId,
  MessageId,
  NodeId,
  ProjectId,
  RunAttemptId,
  RunId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";

import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";
import { CodexProviderCapabilities } from "../orchestration-v2/Adapters/CodexAdapterSupport.ts";
import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import * as ProviderAdapterRegistry from "../orchestration-v2/ProviderAdapterRegistry.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import {
  archiveSettledThreads,
  DAY_MS,
  isAutoArchiveSettledCandidate,
  settledArchiveGuardFailureReason,
  type ArchiveSettledCandidate,
} from "./autoArchiveSettled.ts";

class FakeArchiveError extends Schema.TaggedError<FakeArchiveError>()("FakeArchiveError", {
  message: Schema.String,
}) {}

const NOW_MS = Date.parse("2026-12-25T12:00:00.000Z");
const at = (deltaMs: number) => DateTime.makeUnsafe(NOW_MS + deltaMs);

function makeThread(overrides: Partial<ArchiveSettledCandidate> = {}): ArchiveSettledCandidate {
  const id = overrides.id ?? ThreadId.make("thread-1");
  return {
    id,
    projectId: ProjectId.make("project-1"),
    lineage: {
      rootThreadId: id,
      parentThreadId: null,
      relationshipToParent: null,
    },
    delegatedFrom: undefined,
    updatedAt: at(-31 * DAY_MS),
    archivedAt: null,
    unarchivedAt: null,
    deletedAt: null,
    settledOverride: "settled",
    settledAt: at(-31 * DAY_MS),
    pinnedAt: null,
    snoozedUntil: null,
    tags: [],
    status: "idle",
    activityRunStatus: null,
    pendingRuntimeRequest: null,
    pendingGuestMessageCount: 0,
    pendingBackgroundTasks: [],
    latestUserMessageAt: at(-40 * DAY_MS),
    latestRunRequestedAt: at(-40 * DAY_MS),
    latestRunStartedAt: at(-40 * DAY_MS),
    latestRunCompletedAt: at(-40 * DAY_MS),
    latestRunId: null,
    ...overrides,
  };
}

describe("isAutoArchiveSettledCandidate", () => {
  it("matches settled top-level threads older than the cutoff", () => {
    const cutoff = NOW_MS - 30 * DAY_MS;
    expect(isAutoArchiveSettledCandidate(makeThread(), NOW_MS, cutoff)).toBe(true);
    expect(
      isAutoArchiveSettledCandidate(
        makeThread({ settledAt: at(-29 * DAY_MS), updatedAt: at(-29 * DAY_MS) }),
        NOW_MS,
        cutoff,
      ),
    ).toBe(false);
    expect(
      isAutoArchiveSettledCandidate(
        makeThread({ settledAt: at(-1 * DAY_MS), updatedAt: at(-1 * DAY_MS) }),
        NOW_MS,
        null,
      ),
    ).toBe(true);
  });

  it("gives explicitly unarchived threads a fresh retention window without letting background updatedAt bumps postpone archiving", () => {
    const cutoff = NOW_MS - 30 * DAY_MS;
    const restored = makeThread({
      settledAt: at(-45 * DAY_MS),
      unarchivedAt: at(-2 * DAY_MS),
      updatedAt: at(-2 * DAY_MS),
    });
    expect(isAutoArchiveSettledCandidate(restored, NOW_MS, cutoff)).toBe(false);
    expect(isAutoArchiveSettledCandidate(restored, NOW_MS, null)).toBe(true);

    const backgroundMetadataUpdated = makeThread({
      settledAt: at(-45 * DAY_MS),
      unarchivedAt: null,
      updatedAt: at(-2 * DAY_MS),
    });
    expect(isAutoArchiveSettledCandidate(backgroundMetadataUpdated, NOW_MS, cutoff)).toBe(true);
  });

  it("skips hidden-tag threads when hiddenTags are supplied", () => {
    const hidden = makeThread({ tags: ["private"] });
    expect(isAutoArchiveSettledCandidate(hidden, NOW_MS, null, null, new Set(["private"]))).toBe(
      false,
    );
    expect(isAutoArchiveSettledCandidate(hidden, NOW_MS, null, null, null)).toBe(true);
  });

  it("skips active, pinned, snoozed, archived, subagent, side-chat, and busy threads", () => {
    expect(isAutoArchiveSettledCandidate(makeThread({ settledOverride: null }), NOW_MS, null)).toBe(
      false,
    );
    expect(isAutoArchiveSettledCandidate(makeThread({ settledAt: null }), NOW_MS, null)).toBe(
      false,
    );
    expect(
      isAutoArchiveSettledCandidate(makeThread({ pinnedAt: at(-5 * DAY_MS) }), NOW_MS, null),
    ).toBe(false);
    expect(
      isAutoArchiveSettledCandidate(makeThread({ snoozedUntil: at(DAY_MS) }), NOW_MS, null),
    ).toBe(false);
    expect(
      isAutoArchiveSettledCandidate(makeThread({ archivedAt: at(-DAY_MS) }), NOW_MS, null),
    ).toBe(false);
    expect(
      isAutoArchiveSettledCandidate(
        makeThread({
          lineage: {
            rootThreadId: ThreadId.make("root"),
            parentThreadId: ThreadId.make("root"),
            relationshipToParent: "subagent",
          },
        }),
        NOW_MS,
        null,
      ),
    ).toBe(false);
    expect(
      isAutoArchiveSettledCandidate(
        makeThread({
          lineage: {
            rootThreadId: ThreadId.make("root"),
            parentThreadId: ThreadId.make("root"),
            relationshipToParent: null,
            sideChat: true,
          },
        }),
        NOW_MS,
        null,
      ),
    ).toBe(false);
    expect(isAutoArchiveSettledCandidate(makeThread({ status: "running" }), NOW_MS, null)).toBe(
      false,
    );
    expect(
      isAutoArchiveSettledCandidate(makeThread({ pendingGuestMessageCount: 1 }), NOW_MS, null),
    ).toBe(false);
  });

  it("honors project filtering when provided", () => {
    const projectA = ProjectId.make("project-a");
    const projectB = ProjectId.make("project-b");
    expect(
      isAutoArchiveSettledCandidate(
        makeThread({ projectId: projectA }),
        NOW_MS,
        null,
        new Set([projectA]),
      ),
    ).toBe(true);
    expect(
      isAutoArchiveSettledCandidate(
        makeThread({ projectId: projectB }),
        NOW_MS,
        null,
        new Set([projectA]),
      ),
    ).toBe(false);
  });
});

describe("settledArchiveGuardFailureReason", () => {
  it("rejects threads modified after snapshotAt or with queued/active work", () => {
    const thread = makeThread({ updatedAt: at(-31 * DAY_MS) });
    expect(
      settledArchiveGuardFailureReason({
        thread,
        snapshotAt: at(-31 * DAY_MS),
        cutoffAt: at(-30 * DAY_MS),
        nowMs: NOW_MS,
        hasArchiveWork: false,
      }),
    ).toBeNull();
    expect(
      settledArchiveGuardFailureReason({
        thread: { ...thread, updatedAt: at(-1_000) },
        snapshotAt: at(-31 * DAY_MS),
        cutoffAt: at(-30 * DAY_MS),
        nowMs: NOW_MS,
        hasArchiveWork: false,
      }),
    ).not.toBeNull();
    expect(
      settledArchiveGuardFailureReason({
        thread,
        snapshotAt: at(-31 * DAY_MS),
        cutoffAt: at(-30 * DAY_MS),
        nowMs: NOW_MS,
        hasArchiveWork: true,
      }),
    ).not.toBeNull();
  });
});

describe("archiveSettledThreads", () => {
  it.effect(
    "archives eligible threads, attaches settledArchiveGuard, and skips busy descendants, hidden tags, terminals, scripts, and failures",
    () =>
      Effect.gen(function* () {
        const archived: Array<{ threadId: string; hasCutoff: boolean }> = [];
        let counter = 0;
        const parentWithBusySideChat = ThreadId.make("parent-busy-side");
        const parentWithBusySideTerm = ThreadId.make("parent-busy-side-term");
        const threads = [
          makeThread({
            id: ThreadId.make("ok"),
            settledAt: at(-40 * DAY_MS),
            updatedAt: at(-40 * DAY_MS),
          }),
          makeThread({
            id: ThreadId.make("recent"),
            settledAt: at(-5 * DAY_MS),
            updatedAt: at(-5 * DAY_MS),
          }),
          makeThread({
            id: ThreadId.make("hidden"),
            settledAt: at(-40 * DAY_MS),
            updatedAt: at(-40 * DAY_MS),
            tags: ["secret"],
          }),
          makeThread({
            id: ThreadId.make("term"),
            settledAt: at(-40 * DAY_MS),
            updatedAt: at(-40 * DAY_MS),
          }),
          makeThread({
            id: ThreadId.make("script"),
            settledAt: at(-40 * DAY_MS),
            updatedAt: at(-40 * DAY_MS),
          }),
          makeThread({
            id: ThreadId.make("fail"),
            settledAt: at(-40 * DAY_MS),
            updatedAt: at(-40 * DAY_MS),
          }),
          makeThread({
            id: parentWithBusySideChat,
            settledAt: at(-40 * DAY_MS),
            updatedAt: at(-40 * DAY_MS),
          }),
          makeThread({
            id: ThreadId.make("side-running"),
            lineage: {
              rootThreadId: parentWithBusySideChat,
              parentThreadId: parentWithBusySideChat,
              relationshipToParent: null,
              sideChat: true,
            },
            status: "waiting",
          }),
          makeThread({
            id: parentWithBusySideTerm,
            settledAt: at(-40 * DAY_MS),
            updatedAt: at(-40 * DAY_MS),
          }),
          makeThread({
            id: ThreadId.make("side-term"),
            lineage: {
              rootThreadId: parentWithBusySideTerm,
              parentThreadId: parentWithBusySideTerm,
              relationshipToParent: null,
              sideChat: true,
            },
          }),
        ];

        const result = yield* archiveSettledThreads({
          readThreads: Effect.succeed(threads),
          dispatchArchive: ({ threadId, settledArchiveGuard }) =>
            threadId === ThreadId.make("fail")
              ? Effect.fail(new FakeArchiveError({ message: "boom" }))
              : Effect.sync(() => {
                  archived.push({
                    threadId,
                    hasCutoff: settledArchiveGuard.cutoffAt !== undefined,
                  });
                }),
          hasActiveSubprocess: (threadId) =>
            Effect.succeed(
              threadId === ThreadId.make("term") || threadId === ThreadId.make("side-term"),
            ),
          hasPendingSettleScript: (threadId) => threadId === ThreadId.make("script"),
          uuidV4: () => Effect.sync(() => `u-${++counter}`),
          olderThanDays: 30,
          hiddenTags: ["secret"],
          nowMs: NOW_MS,
        });

        expect(archived).toEqual([{ threadId: "ok", hasCutoff: true }]);
        expect(result).toEqual({ archivedCount: 1, skippedCount: 5 });
      }),
  );
});

const testInstanceId = ProviderInstanceId.make("codex");
const testModelSelection = { instanceId: testInstanceId, model: "gpt-5.1-codex" };
const testAdapter = {
  instanceId: testInstanceId,
  driver: ProviderDriverKind.make("codex"),
  getCapabilities: () => Effect.succeed(CodexProviderCapabilities),
  planSelectionTransition: () => Effect.succeed({ type: "apply_on_next_turn" as const }),
  openSession: () => Effect.die("No provider process needed for settled archive guard tests"),
} as ProviderAdapter.ProviderAdapter["Service"];

const makeOrchestratorTestLayer = () => {
  const databaseLayer = SqlitePersistence.layerMemory;
  return Layer.mergeAll(
    databaseLayer,
    ProjectionStore.layer.pipe(Layer.provide(NodeCrypto.layerDigest), Layer.provide(databaseLayer)),
    ProviderReplayHarness.layerWithRegistry(
      { name: "fork-auto-archive-settled" },
      ProviderAdapterRegistry.layerFromAdapters([testAdapter]),
      {
        databaseLayer,
        runEffectWorker: false,
      },
    ),
  );
};

describe("OrchestratorV2 settledArchiveGuard", () => {
  it.effect(
    "archives settled threads with completed runs, rejects active/queued runs, and tracks unarchivedAt separately from background metadata updates",
    () =>
      Effect.gen(function* () {
        const orchestrator = yield* Orchestrator.OrchestratorV2;
        const projections = yield* ProjectionStore.ProjectionStoreV2;
        const projectId = ProjectId.make("project:auto-archive");

        yield* TestClock.setTime(NOW_MS - 35 * DAY_MS);
        const oldNow = yield* DateTime.now;

        const completedThreadId = ThreadId.make("thread:settled-with-completed-run");
        const queuedThreadId = ThreadId.make("thread:settled-with-queued-run");
        const restoredThreadId = ThreadId.make("thread:settled-restored");

        for (const [index, threadId] of [
          completedThreadId,
          queuedThreadId,
          restoredThreadId,
        ].entries()) {
          yield* orchestrator.dispatch({
            type: "thread.create",
            commandId: CommandId.make(`create-${index}`),
            threadId,
            projectId,
            title: `Thread ${index}`,
            modelSelection: testModelSelection,
            runtimeMode: "full-access",
            interactionMode: "default",
            branch: "old-branch",
            worktreePath: null,
            createdBy: "user",
            creationSource: "web",
          });
          yield* orchestrator.dispatch({
            type: "thread.settle",
            commandId: CommandId.make(`settle-${index}`),
            threadId,
          });
        }

        // Historical completed run on completedThreadId must NOT block guarded archive.
        yield* projections.apply({
          id: EventId.make("completed-run"),
          type: "run.created",
          threadId: completedThreadId,
          occurredAt: oldNow,
          payload: {
            id: RunId.make("run:completed"),
            threadId: completedThreadId,
            ordinal: 1,
            providerInstanceId: testInstanceId,
            modelSelection: testModelSelection,
            providerThreadId: null,
            userMessageId: MessageId.make("msg:completed"),
            rootNodeId: NodeId.make("node:completed"),
            activeAttemptId: RunAttemptId.make("attempt:completed"),
            status: "completed",
            requestedAt: oldNow,
            startedAt: oldNow,
            completedAt: oldNow,
            checkpointId: null,
            contextHandoffId: null,
          },
        });

        // Queued run on queuedThreadId MUST still block guarded archive.
        yield* projections.apply({
          id: EventId.make("queued-run"),
          type: "run.created",
          threadId: queuedThreadId,
          occurredAt: oldNow,
          payload: {
            id: RunId.make("run:queued"),
            threadId: queuedThreadId,
            ordinal: 1,
            providerInstanceId: testInstanceId,
            modelSelection: testModelSelection,
            providerThreadId: null,
            userMessageId: MessageId.make("msg:queued"),
            rootNodeId: NodeId.make("node:queued"),
            activeAttemptId: RunAttemptId.make("attempt:queued"),
            status: "queued",
            requestedAt: oldNow,
            startedAt: null,
            completedAt: null,
            checkpointId: null,
            contextHandoffId: null,
          },
        });

        // Advance to 2 days ago: simulate background branch sync on completedThreadId and explicit
        // archive + unarchive on restoredThreadId.
        yield* TestClock.setTime(NOW_MS - 2 * DAY_MS);
        yield* orchestrator.dispatch({
          type: "thread.metadata.update",
          commandId: CommandId.make("bg-branch-sync"),
          threadId: completedThreadId,
          branch: "reconciled-branch",
        });
        yield* orchestrator.dispatch({
          type: "thread.archive",
          commandId: CommandId.make("manual-archive-restored"),
          threadId: restoredThreadId,
        });
        yield* orchestrator.dispatch({
          type: "thread.unarchive",
          commandId: CommandId.make("manual-unarchive-restored"),
          threadId: restoredThreadId,
        });

        yield* TestClock.setTime(NOW_MS);
        const restoredShell = yield* projections.getThreadShell(restoredThreadId);
        expect(restoredShell?.unarchivedAt).not.toBeNull();
        const completedShell = yield* projections.getThreadShell(completedThreadId);
        expect(completedShell?.unarchivedAt ?? null).toBeNull();

        let counter = 0;
        const result = yield* archiveSettledThreads({
          readThreads: projections
            .getShellSnapshot({ location: "active" })
            .pipe(Effect.map((snapshot) => snapshot.threads)),
          dispatchArchive: ({ commandId, threadId, settledArchiveGuard }) =>
            orchestrator.dispatch({
              type: "thread.archive",
              commandId,
              threadId,
              settledArchiveGuard,
            }),
          hasActiveSubprocess: () => Effect.succeed(false),
          uuidV4: () => Effect.sync(() => `u-${++counter}`),
          olderThanDays: 20,
          nowMs: NOW_MS,
        });

        // completedThreadId archived (even with a completed run and recent branch metadata sync);
        // restoredThreadId skipped because unarchivedAt is 2 days ago;
        // queuedThreadId skipped because its queued run is rejected under the lock.
        expect(result).toEqual({ archivedCount: 1, skippedCount: 1 });
        expect((yield* projections.getThreadShell(completedThreadId))?.archivedAt).not.toBeNull();
        expect((yield* projections.getThreadShell(queuedThreadId))?.archivedAt).toBeNull();
        expect((yield* projections.getThreadShell(restoredThreadId))?.archivedAt).toBeNull();

        // Direct guarded dispatch on queuedThreadId explicitly reports active/queued work.
        const queuedShell = yield* projections.getThreadShell(queuedThreadId);
        const queuedOutcome = yield* orchestrator
          .dispatch({
            type: "thread.archive",
            commandId: CommandId.make("direct-guarded-queued"),
            threadId: queuedThreadId,
            settledArchiveGuard: {
              snapshotAt: queuedShell!.updatedAt,
              cutoffAt: DateTime.makeUnsafe(NOW_MS - 20 * DAY_MS),
            },
          })
          .pipe(Effect.result);
        expect(Result.isFailure(queuedOutcome)).toBe(true);
      }).pipe(Effect.provide(makeOrchestratorTestLayer())),
  );
});
