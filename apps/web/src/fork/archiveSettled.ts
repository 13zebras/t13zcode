import {
  createEnvironmentRpcCommand,
  isAtomCommandInterrupted,
  runAtomCommand,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts/baseSchemas";
import { FORK_ARCHIVE_SETTLED_THREADS_WS_METHOD } from "@t3tools/contracts/rpc";
import type * as AsyncResult from "effect/reactivity/AsyncResult";

import { connectionAtomRuntime } from "../connection/runtime";
import { refreshArchivedThreadsForEnvironment } from "../lib/archivedThreadsState";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { readEnvironmentScope } from "../state/session";

export const forkArchiveSettledThreads = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "fork:archive-settled-threads",
  tag: FORK_ARCHIVE_SETTLED_THREADS_WS_METHOD,
});

export async function archiveSelectedThreadEntries<
  TEntry extends { readonly threadKey: string },
>(input: {
  entries: readonly TEntry[];
  archive: (entry: TEntry) => Promise<AtomCommandResult<unknown, unknown> | null>;
}) {
  const archivedThreadKeys = new Set<string>();
  let firstFailure: AsyncResult.Failure<unknown, unknown> | null = null;

  for (const entry of input.entries) {
    const result = await input.archive(entry);
    if (result === null) continue;
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) break;
      firstFailure ??= result;
      continue;
    }
    archivedThreadKeys.add(entry.threadKey);
  }

  return { archivedThreadKeys, firstFailure };
}

export interface ArchiveSettledAcrossEnvironmentsResult {
  readonly archivedCount: number;
  readonly skippedCount: number;
  readonly firstError: unknown;
  readonly interrupted: boolean;
}

/**
 * Bulk-archives eligible settled threads on the server across the given environments, respecting
 * any active project scope filter and per-environment operate permission.
 */
export async function archiveSettledAcrossEnvironments(input: {
  readonly environmentIds: ReadonlyArray<EnvironmentId>;
  readonly projectIdsByEnvironment?: ReadonlyMap<EnvironmentId, ReadonlyArray<ProjectId>>;
  readonly olderThanDays?: number | null;
}): Promise<ArchiveSettledAcrossEnvironmentsResult> {
  let archivedCount = 0;
  let skippedCount = 0;
  let firstError: unknown = null;
  let interrupted = false;

  const targets = input.environmentIds.filter((environmentId) => {
    if (!readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return false;
    if (!input.projectIdsByEnvironment) return true;
    const projectIds = input.projectIdsByEnvironment.get(environmentId);
    return projectIds !== undefined && projectIds.length > 0;
  });

  for (const environmentId of targets) {
    const projectIds = input.projectIdsByEnvironment?.get(environmentId);
    const result = await runAtomCommand(
      appAtomRegistry,
      forkArchiveSettledThreads,
      {
        environmentId,
        input: {
          ...(input.olderThanDays != null ? { olderThanDays: input.olderThanDays } : {}),
          ...(projectIds !== undefined ? { projectIds: [...projectIds] } : {}),
        },
      },
      { reportFailure: false },
    );
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) {
        interrupted = true;
        break;
      }
      firstError ??= squashAtomCommandFailure(result);
      continue;
    }
    archivedCount += result.value.archivedCount;
    skippedCount += result.value.skippedCount;
    if (result.value.archivedCount > 0) {
      refreshArchivedThreadsForEnvironment(environmentId);
    }
  }

  return { archivedCount, skippedCount, firstError, interrupted };
}
