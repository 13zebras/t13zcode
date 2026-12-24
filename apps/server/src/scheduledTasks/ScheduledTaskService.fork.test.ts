import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { expect, it } from "@effect/vitest";
import { ScheduledTaskUpsertInput } from "@t3tools/contracts/scheduledTask";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as TestClock from "effect/testing/TestClock";
import { vi } from "vite-plus/test";

import { skipsMissedScheduledRun } from "../fork/scheduledTasks.ts";
import * as ThreadLaunchService from "../orchestration-v2/ThreadLaunchService.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as Scheduler from "../scheduling/Scheduler.ts";
import * as SecretRequests from "../secrets/SecretRequests.ts";
import * as ScheduledTaskService from "./ScheduledTaskService.ts";

vi.mock("@t3tools/shared/fork/policy", async (load) =>
  (await import("@t3tools/shared/fork/testing")).withSwitchesOff(
    await load(),
    "skipMissedScheduledRuns",
  ),
);

const decodeUpsertInput = Schema.decodeUnknownEffect(ScheduledTaskUpsertInput);

const at = (hour: number, minute = 0, day = 1) =>
  DateTime.makeZonedUnsafe(
    { year: 2026, month: 7, day, hour, minute, second: 0, millisecond: 0 },
    { timeZone: DateTime.zoneMakeLocal(), adjustForTimeZone: true },
  );

it("skips a missed fixed-time slot only with skipMissedScheduledRuns on", () => {
  const schedule = { type: "fixed_time", timeOfDay: "03:00" } as const;
  expect(skipsMissedScheduledRun(schedule, at(3), at(9), true)).toBe(true);
  expect(skipsMissedScheduledRun(schedule, at(3), at(9), false)).toBe(false);
  expect(skipsMissedScheduledRun(schedule, at(3), at(3, 5), true)).toBe(false);
});

it.effect(
  "with skipMissedScheduledRuns off, a slot missed while the server was off runs once on return",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(DateTime.toEpochMillis(at(1)));
      const launches = yield* Ref.make(0);
      const layerDependencies = Layer.mergeAll(
        NodeCrypto.layer,
        Scheduler.layer,
        ManagedPolicy.layerTest(),
        Layer.mock(ThreadLaunchService.ThreadLaunchService)({
          launch: () =>
            Ref.update(launches, (count) => count + 1).pipe(
              Effect.as({ threadId: "thread-catch-up", resumed: false } as never),
            ),
        }),
        Layer.mock(ManagedProjectFolders.ManagedProjectFolders)({
          namedProjectsRoot: "/projects",
          isScratchProject: () => Effect.succeed(false),
        }),
        Layer.mock(ThreadManagementService.ThreadManagementService)({}),
        Layer.mock(SecretRequests.SecretRequests)({}),
      );
      const withServer = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
        effect.pipe(
          Effect.provide(ScheduledTaskService.layer.pipe(Layer.provide(layerDependencies))),
        );

      const taskId = yield* withServer(
        Effect.gen(function* () {
          const service = yield* ScheduledTaskService.ScheduledTaskService;
          const { task } = yield* service.upsert(
            yield* decodeUpsertInput({
              title: "Upstream nightly merge",
              prompt: "Run the nightly merge.",
              enabled: true,
              schedule: { type: "fixed_time", timeOfDay: "03:00" },
              projectId: "project-catch-up",
              workspaceStrategy: { type: "root" },
              modelSelection: { instanceId: "codex", model: "gpt-5.4" },
              runtimeMode: "full-access",
              interactionMode: "default",
            }),
          );
          return task.id;
        }),
      );

      // The server is off across the 03:00 slot and comes back at 07:30.
      yield* TestClock.setTime(DateTime.toEpochMillis(at(7, 30)));
      const [listed] = yield* withServer(
        Effect.gen(function* () {
          const service = yield* ScheduledTaskService.ScheduledTaskService;
          yield* TestClock.adjust("6 seconds");
          yield* TestClock.adjust("6 seconds");
          return (yield* service.list()).tasks;
        }),
      );

      expect(listed?.id).toBe(taskId);
      expect(yield* Ref.get(launches)).toBe(1);
      expect(listed?.nextRunAt).toBe(DateTime.formatIso(DateTime.toUtc(at(3, 0, 2))));
    }).pipe(Effect.provide(SqlitePersistence.layerMemory)),
);
