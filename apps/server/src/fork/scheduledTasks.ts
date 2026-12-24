import type { ScheduledTaskSchedule } from "@t3tools/contracts/scheduledTask";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import type * as DateTime from "effect/DateTime";

import { isMissedFixedTimeRun } from "../scheduledTasks/Schedule.ts";

/**
 * Whether the scheduler skips a fixed-time run whose slot passed while the server was off or the
 * Mac slept. Upstream skips it until the next slot. With `forkPolicy.skipMissedScheduledRuns` off,
 * the task runs once as soon as the server is back, and its next slot follows from then.
 */
export const skipsMissedScheduledRun = (
  schedule: ScheduledTaskSchedule,
  dueAt: DateTime.DateTime,
  now: DateTime.DateTime,
  skip = forkPolicy.skipMissedScheduledRuns,
): boolean => skip && isMissedFixedTimeRun(schedule, dueAt, now);
