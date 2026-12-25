import { describe, expect, it } from "@effect/vitest";
import { ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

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

  it("gives recently unarchived/updated threads a fresh retention window for age cutoffs", () => {
    const cutoff = NOW_MS - 30 * DAY_MS;
    const restored = makeThread({
      settledAt: at(-45 * DAY_MS),
      updatedAt: at(-2 * DAY_MS),
    });
    expect(isAutoArchiveSettledCandidate(restored, NOW_MS, cutoff)).toBe(false);
    expect(isAutoArchiveSettledCandidate(restored, NOW_MS, null)).toBe(true);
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
