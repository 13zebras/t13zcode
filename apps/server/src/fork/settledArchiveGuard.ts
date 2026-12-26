import {
  backgroundWorkHoldsCompletion,
  isPullRequestWatchTask,
} from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import type { ProjectId } from "@t3tools/contracts/baseSchemas";
import {
  isListedThreadLineage,
  isMovedThreadId,
  type OrchestrationV2ThreadShell,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";

export const DAY_MS = 24 * 60 * 60 * 1_000;
const QUEUED_TURN_START_GRACE_MS = 30_000;

export type ArchiveSettledCandidate = Pick<
  OrchestrationV2ThreadShell,
  | "id"
  | "projectId"
  | "lineage"
  | "delegatedFrom"
  | "updatedAt"
  | "archivedAt"
  | "unarchivedAt"
  | "deletedAt"
  | "settledOverride"
  | "settledAt"
  | "pinnedAt"
  | "snoozedUntil"
  | "tags"
  | "status"
  | "activityRunStatus"
  | "pendingRuntimeRequest"
  | "pendingGuestMessageCount"
  | "pendingBackgroundTasks"
  | "latestUserMessageAt"
  | "latestRunRequestedAt"
  | "latestRunStartedAt"
  | "latestRunCompletedAt"
  | "latestRunId"
>;

function toMillis(value: DateTime.Utc | null | undefined): number | null {
  return value == null ? null : DateTime.toEpochMillis(value);
}

function isSnoozedAt(
  thread: Pick<ArchiveSettledCandidate, "snoozedUntil">,
  nowMs: number,
): boolean {
  const snoozedUntilMs = toMillis(thread.snoozedUntil);
  return snoozedUntilMs !== null && snoozedUntilMs > nowMs;
}

function hasQueuedTurnStart(
  thread: Pick<
    ArchiveSettledCandidate,
    | "latestUserMessageAt"
    | "latestRunRequestedAt"
    | "latestRunStartedAt"
    | "latestRunCompletedAt"
    | "latestRunId"
    | "status"
  >,
  nowMs: number,
): boolean {
  const messageAtMs = toMillis(thread.latestUserMessageAt);
  if (messageAtMs === null || thread.status === "failed") return false;
  const age = nowMs - messageAtMs;
  if (Number.isNaN(age) || Math.abs(age) > QUEUED_TURN_START_GRACE_MS) return false;
  if (thread.latestRunId === null) return true;
  return [
    toMillis(thread.latestRunRequestedAt),
    toMillis(thread.latestRunStartedAt),
    toMillis(thread.latestRunCompletedAt),
  ].every((value) => value === null || value < messageAtMs);
}

export function normalizeHiddenTags(
  hiddenTags: ReadonlyArray<string> | null | undefined,
): ReadonlySet<string> | null {
  if (!hiddenTags || hiddenTags.length === 0) return null;
  const normalized = hiddenTags.map((tag) => tag.trim()).filter((tag) => tag !== "");
  return normalized.length > 0 ? new Set(normalized) : null;
}

function hasMatchingHiddenTag(
  tags: ReadonlyArray<string> | undefined,
  hiddenTags: ReadonlySet<string> | null,
): boolean {
  if (hiddenTags === null || !tags || tags.length === 0) return false;
  return tags.some((tag) => hiddenTags.has(tag));
}

/**
 * Retention anchor for age-based settled archiving: `max(settledAt, unarchivedAt)`.
 * Explicitly restoring an archived thread stamps `unarchivedAt = now` while preserving
 * `settledAt`, so restored threads receive a fresh retention window without letting
 * background metadata updates (such as worktree branch reconciliation) postpone archiving.
 */
function settledArchiveAnchorMs(
  thread: Pick<ArchiveSettledCandidate, "settledAt" | "unarchivedAt">,
): number | null {
  if (thread.settledAt === null) return null;
  const settledMs = DateTime.toEpochMillis(thread.settledAt);
  const unarchivedMs = toMillis(thread.unarchivedAt);
  return unarchivedMs === null ? settledMs : Math.max(settledMs, unarchivedMs);
}

/** Whether a thread (parent, side chat, or subagent) has live/pending work that archiving would disrupt. */
export function isThreadBusyForSettledArchive(
  thread: Pick<
    ArchiveSettledCandidate,
    | "status"
    | "activityRunStatus"
    | "pendingRuntimeRequest"
    | "pendingGuestMessageCount"
    | "pendingBackgroundTasks"
    | "latestUserMessageAt"
    | "latestRunRequestedAt"
    | "latestRunStartedAt"
    | "latestRunCompletedAt"
    | "latestRunId"
  >,
  nowMs: number,
): boolean {
  if (thread.activityRunStatus != null) return true;
  if (
    thread.status === "preparing" ||
    thread.status === "starting" ||
    thread.status === "running" ||
    thread.status === "waiting"
  ) {
    return true;
  }
  if (thread.pendingRuntimeRequest !== null) return true;
  if ((thread.pendingGuestMessageCount ?? 0) > 0) return true;
  const pendingTasks = thread.pendingBackgroundTasks ?? [];
  if (backgroundWorkHoldsCompletion(pendingTasks)) return true;
  if (pendingTasks.some(isPullRequestWatchTask)) return true;
  return hasQueuedTurnStart(thread, nowMs);
}

/**
 * A settled top-level thread that can be archived without disrupting active work, pinned items,
 * snoozed timers, hidden-tag filters, or pending requests.
 */
export function isAutoArchiveSettledCandidate(
  thread: ArchiveSettledCandidate,
  nowMs: number,
  cutoffMs: number | null,
  projectIds: ReadonlySet<ProjectId> | null = null,
  hiddenTags: ReadonlySet<string> | null = null,
): boolean {
  if (thread.archivedAt !== null || thread.deletedAt !== null) return false;
  if (thread.settledOverride !== "settled" || thread.settledAt === null) return false;
  if (!isListedThreadLineage(thread.lineage) || thread.delegatedFrom != null) return false;
  if (isMovedThreadId(thread.id)) return false;
  if (projectIds !== null && !projectIds.has(thread.projectId)) return false;
  if (hasMatchingHiddenTag(thread.tags, hiddenTags)) return false;
  if (thread.pinnedAt != null) return false;
  if (isSnoozedAt(thread, nowMs)) return false;
  if (isThreadBusyForSettledArchive(thread, nowMs)) return false;
  if (cutoffMs !== null) {
    const anchorMs = settledArchiveAnchorMs(thread);
    if (anchorMs === null || anchorMs > cutoffMs) return false;
  }
  return true;
}

/** Re-validates a guarded settled archive under the thread lock before mutating anything. */
export function settledArchiveGuardFailureReason(input: {
  readonly thread: ArchiveSettledCandidate;
  readonly snapshotAt: DateTime.Utc;
  readonly cutoffAt?: DateTime.Utc | undefined;
  readonly nowMs: number;
  readonly hasArchiveWork: boolean;
}): string | null {
  const { thread, snapshotAt, cutoffAt, nowMs, hasArchiveWork } = input;
  if (thread.archivedAt !== null || thread.deletedAt !== null) {
    return "Thread is no longer active.";
  }
  if (DateTime.toEpochMillis(thread.updatedAt) > DateTime.toEpochMillis(snapshotAt)) {
    return "Thread changed before automatic archive.";
  }
  if (
    !isAutoArchiveSettledCandidate(
      thread,
      nowMs,
      cutoffAt === undefined ? null : DateTime.toEpochMillis(cutoffAt),
    )
  ) {
    return "Thread is no longer eligible for automatic archive.";
  }
  if (hasArchiveWork) {
    return "Thread has active or queued work.";
  }
  return null;
}
