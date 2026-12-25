import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";

import { EnvironmentAuthorizationError } from "../auth.ts";
import { NonNegativeInt, ProjectId } from "../baseSchemas.ts";
import { T13zAutoArchiveSettledAfterDays } from "./t13zSettings.ts";

/** Bulk-archives eligible settled threads on the server (fork/FORK.md, "Settled threads"). */
export const FORK_ARCHIVE_SETTLED_THREADS_WS_METHOD = "server.forkArchiveSettledThreads" as const;

export const ForkArchiveSettledThreadsInput = Schema.Struct({
  /** Archive only threads settled at least this many days ago; omit or null for all settled. */
  olderThanDays: Schema.optionalKey(Schema.NullOr(T13zAutoArchiveSettledAfterDays)),
  /** Limit to threads in these projects; omit for all projects on the server. */
  projectIds: Schema.optionalKey(Schema.Array(ProjectId)),
  /** Exclude threads hidden by the server's `hiddenThreadTags` setting (defaults to true). */
  excludeHiddenTags: Schema.optionalKey(Schema.Boolean),
});
export type ForkArchiveSettledThreadsInput = typeof ForkArchiveSettledThreadsInput.Type;

export const ForkArchiveSettledThreadsOutput = Schema.Struct({
  archivedCount: NonNegativeInt,
  skippedCount: NonNegativeInt,
});
export type ForkArchiveSettledThreadsOutput = typeof ForkArchiveSettledThreadsOutput.Type;

export class ForkArchiveSettledThreadsError extends Schema.TaggedError<ForkArchiveSettledThreadsError>()(
  "ForkArchiveSettledThreadsError",
  {
    message: Schema.String,
    cause: Schema.optional(Schema.Defect()),
  },
) {}

export const ForkArchiveSettledThreadsRpc = Rpc.make(FORK_ARCHIVE_SETTLED_THREADS_WS_METHOD, {
  payload: ForkArchiveSettledThreadsInput,
  success: ForkArchiveSettledThreadsOutput,
  error: Schema.Union([ForkArchiveSettledThreadsError, EnvironmentAuthorizationError]),
});
