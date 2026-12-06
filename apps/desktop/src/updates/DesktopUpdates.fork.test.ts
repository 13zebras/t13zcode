import { assert, it } from "@effect/vitest";
import { forkIdentity } from "@t3tools/shared/fork/identity";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Effect from "effect/Effect";

import * as DesktopUpdates from "./DesktopUpdates.ts";
import { makeHarness } from "./updatesTestHarness.ts";

it.effect.skipIf(forkPolicy.updateTrackSwitch)("refuses a switch to another update track", () => {
  const harness = makeHarness({ appVersion: "0.0.17" });
  return Effect.scoped(
    Effect.gen(function* () {
      const updates = yield* DesktopUpdates.DesktopUpdates;
      yield* updates.configure;

      const error = yield* updates.setChannel("nightly").pipe(Effect.flip);
      assert.equal(error._tag, "DesktopUpdateChannelManagedError");
      assert.include(String(error.message), forkIdentity.appName);
      assert.equal((yield* updates.getState).channel, "latest");
      // The build's own track is still accepted.
      yield* updates.setChannel("latest");
    }),
  ).pipe(Effect.provide(harness.layer));
});

it.effect.skipIf(forkPolicy.differentialUpdates)("downloads every update as one whole file", () => {
  const harness = makeHarness({ appVersion: "0.0.17" });
  return Effect.scoped(
    Effect.gen(function* () {
      yield* (yield* DesktopUpdates.DesktopUpdates).configure;
      assert.isTrue(harness.disableDifferentialDownload());
    }),
  ).pipe(Effect.provide(harness.layer));
});
