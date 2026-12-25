import { makeDrainableWorker } from "@t3tools/shared/DrainableWorker";
import { CommandId, type ProjectId, type ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkArchiveSettledThreadsOutput } from "@t3tools/contracts/rpc";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import * as Orchestrator from "../orchestration-v2/Orchestrator.ts";
import * as PendingSettleScripts from "../orchestration-v2/PendingSettleScripts.ts";
import * as ProjectionStore from "../orchestration-v2/ProjectionStore.ts";
import { forkParked } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as TerminalManager from "../terminal/Manager.ts";
import {
  DAY_MS,
  isAutoArchiveSettledCandidate,
  isThreadBusyForSettledArchive,
  normalizeHiddenTags,
  type ArchiveSettledCandidate,
} from "./settledArchiveGuard.ts";

export {
  DAY_MS,
  isAutoArchiveSettledCandidate,
  isThreadBusyForSettledArchive,
  settledArchiveAnchorMs,
  settledArchiveGuardFailureReason,
  type ArchiveSettledCandidate,
} from "./settledArchiveGuard.ts";

const AUTO_ARCHIVE_SWEEP_INTERVAL = "15 minutes";
const ARCHIVE_CONCURRENCY = 4;

export interface SettledArchiveGuard {
  readonly snapshotAt: DateTime.Utc;
  readonly cutoffAt?: DateTime.Utc;
}

function unarchivedDescendantsByRoot(
  threads: ReadonlyArray<ArchiveSettledCandidate>,
): ReadonlyMap<ThreadId, ReadonlyArray<ArchiveSettledCandidate>> {
  const byRoot = new Map<ThreadId, ArchiveSettledCandidate[]>();
  for (const thread of threads) {
    if (thread.archivedAt !== null || thread.deletedAt !== null) continue;
    const rootId = thread.lineage.rootThreadId;
    if (rootId === thread.id) continue;
    const list = byRoot.get(rootId) ?? [];
    list.push(thread);
    byRoot.set(rootId, list);
  }
  return byRoot;
}

export const archiveSettledThreads = Effect.fn("ForkAutoArchiveSettled.archiveSettledThreads")(
  function* <E, R, DispatchError>(input: {
    readonly readThreads: Effect.Effect<ReadonlyArray<ArchiveSettledCandidate>, E, R>;
    readonly dispatchArchive: (input: {
      readonly commandId: CommandId;
      readonly threadId: ThreadId;
      readonly settledArchiveGuard: SettledArchiveGuard;
    }) => Effect.Effect<unknown, DispatchError>;
    readonly hasActiveSubprocess: (threadId: ThreadId) => Effect.Effect<boolean>;
    readonly hasPendingSettleScript?: (threadId: ThreadId) => boolean;
    readonly uuidV4: () => Effect.Effect<string>;
    readonly olderThanDays?: number | null | undefined;
    readonly projectIds?: ReadonlyArray<ProjectId> | undefined;
    readonly hiddenTags?: ReadonlyArray<string> | null | undefined;
    readonly commandTag?: string;
    readonly nowMs?: number;
  }): Effect.fn.Return<ForkArchiveSettledThreadsOutput, E, R> {
    const threads = yield* input.readThreads;
    if (threads.length === 0) return { archivedCount: 0, skippedCount: 0 };
    const nowMs = input.nowMs ?? DateTime.toEpochMillis(yield* DateTime.now);
    const cutoffMs = input.olderThanDays == null ? null : nowMs - input.olderThanDays * DAY_MS;
    const cutoffAt = cutoffMs === null ? undefined : DateTime.makeUnsafe(cutoffMs);
    const projectFilter = input.projectIds === undefined ? null : new Set(input.projectIds);
    const hiddenTagSet = normalizeHiddenTags(input.hiddenTags);
    const descendantsByRoot = unarchivedDescendantsByRoot(threads);
    const candidates = threads.filter((thread) =>
      isAutoArchiveSettledCandidate(thread, nowMs, cutoffMs, projectFilter, hiddenTagSet),
    );
    if (candidates.length === 0) return { archivedCount: 0, skippedCount: 0 };

    const tag = input.commandTag ?? "fork-archive-settled";
    let archivedCount = 0;
    let skippedCount = 0;

    yield* Effect.forEach(
      candidates,
      (thread) =>
        Effect.gen(function* () {
          const descendants = descendantsByRoot.get(thread.id) ?? [];
          if (descendants.some((child) => isThreadBusyForSettledArchive(child, nowMs))) {
            skippedCount += 1;
            return;
          }
          const threadsToCheck = [thread.id, ...descendants.map((child) => child.id)];
          if (threadsToCheck.some((id) => input.hasPendingSettleScript?.(id) === true)) {
            skippedCount += 1;
            return;
          }
          for (const id of threadsToCheck) {
            if (yield* input.hasActiveSubprocess(id)) {
              skippedCount += 1;
              return;
            }
          }
          const uuid = yield* input.uuidV4();
          yield* input.dispatchArchive({
            commandId: CommandId.make(`server:${tag}:${thread.id}:${uuid}`),
            threadId: thread.id,
            settledArchiveGuard: {
              snapshotAt: thread.updatedAt,
              ...(cutoffAt !== undefined ? { cutoffAt } : {}),
            },
          });
          archivedCount += 1;
        }).pipe(
          Effect.catch((error) =>
            Effect.logWarning("archiving settled thread skipped", {
              threadId: thread.id,
              error,
            }).pipe(
              Effect.andThen(
                Effect.sync(() => {
                  skippedCount += 1;
                }),
              ),
            ),
          ),
          Effect.catchDefect((defect) =>
            Effect.logWarning("archiving settled thread skipped", {
              threadId: thread.id,
              defect,
            }).pipe(
              Effect.andThen(
                Effect.sync(() => {
                  skippedCount += 1;
                }),
              ),
            ),
          ),
        ),
      { concurrency: ARCHIVE_CONCURRENCY, discard: true },
    );

    return { archivedCount, skippedCount };
  },
);

export const make = Effect.gen(function* () {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const settingsService = yield* ServerSettings.ServerSettingsService;
  const terminals = yield* TerminalManager.TerminalManager;
  const pendingSettleScripts = Option.getOrUndefined(
    yield* Effect.serviceOption(PendingSettleScripts.PendingSettleScripts),
  );
  const random = yield* SecureRandom.SecureRandom;

  const sweep = Effect.fn("ForkAutoArchiveSettled.sweep")(
    function* () {
      const settings = yield* settingsService.getSettings;
      const days = settings.t13zAutoArchiveSettledAfterDays;
      if (days === null) return;
      yield* archiveSettledThreads({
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
        hasActiveSubprocess: (threadId) => terminals.hasActiveSubprocess({ threadId }),
        ...(pendingSettleScripts
          ? { hasPendingSettleScript: (threadId: ThreadId) => pendingSettleScripts.has(threadId) }
          : {}),
        uuidV4: () => random.uuidV4(),
        olderThanDays: days,
        commandTag: "fork-auto-archive-settled",
      });
    },
    (effect) =>
      effect.pipe(
        Effect.catch((error) =>
          Effect.logWarning("automatic settled thread archive sweep failed", { error }),
        ),
        Effect.catchDefect((defect) =>
          Effect.logWarning("automatic settled thread archive sweep failed", { defect }),
        ),
      ),
  );

  const start = Effect.fn("ForkAutoArchiveSettled.start")(function* (): Effect.fn.Return<
    void,
    never,
    Scope.Scope
  > {
    const worker = yield* makeDrainableWorker<void, never, never>(() => sweep());
    const settingsChanges = yield* settingsService.subscribeChanges;
    const initialSettings = yield* settingsService.getSettings.pipe(Effect.orDie);
    let lastDays = initialSettings.t13zAutoArchiveSettledAfterDays;

    yield* forkParked(
      Effect.gen(function* () {
        yield* worker.enqueue(undefined);
        yield* worker.drain;
      }).pipe(Effect.repeat(Schedule.spaced(AUTO_ARCHIVE_SWEEP_INTERVAL)), Effect.asVoid),
    );

    yield* forkParked(
      Stream.runForEach(settingsChanges, (settings) => {
        const nextDays = settings.t13zAutoArchiveSettledAfterDays;
        if (nextDays === lastDays) return Effect.void;
        lastDays = nextDays;
        return nextDays === null ? Effect.void : worker.enqueue(undefined);
      }),
    );
  });

  return { start, sweep };
});
