import { expect, it } from "@effect/vitest";
import type { DeviceServiceState } from "@t3tools/contracts/device";
import { forkFeatureOffMessage } from "@t3tools/shared/fork/features";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Effect from "effect/Effect";

import type * as DeviceService from "../device/DeviceService.ts";
import { withForkDeviceRefusals } from "./devices.ts";

const STATE = { enabled: false } as unknown as DeviceServiceState;

/** A device service whose every method records that a browser request reached it. */
function upstreamService(reached: string[]) {
  return new Proxy(
    { state: Effect.succeed(STATE), list: Effect.sync(() => (reached.push("list"), STATE)) },
    {
      get: (target, key: string) =>
        key in target
          ? target[key as keyof typeof target]
          : () => Effect.sync(() => (reached.push(key), STATE)),
    },
  ) as unknown as DeviceService.DeviceService["Service"];
}

const input = {} as never;

it.effect("refuses every device request from the browser while devices are off", () =>
  Effect.gen(function* () {
    const reached: string[] = [];
    const service = withForkDeviceRefusals(upstreamService(reached));
    const requests: ReadonlyArray<Effect.Effect<unknown, object>> = [
      service.configure(input),
      service.testHost(input),
      service.easAccount(input),
      service.simlockIdentity(input),
      service.list,
      service.updateTool("hub"),
      service.retryHost(input),
      service.open(input, { workspaceRoot: "/tmp" }),
      service.close(input),
      service.shutdown(input),
      service.detail(input),
      service.action(input),
    ];
    for (const request of requests) {
      const result = yield* Effect.result(request);
      expect(result._tag).toBe(forkPolicy.devices ? "Success" : "Failure");
      if (result._tag === "Failure") {
        expect(result.failure).toMatchObject({ reason: forkFeatureOffMessage("device support") });
      }
    }
    expect(reached.length).toBe(forkPolicy.devices ? requests.length : 0);
  }),
);

it.effect("still reports device state, so the client sees device support as off", () =>
  Effect.gen(function* () {
    const service = withForkDeviceRefusals(upstreamService([]));
    expect(yield* service.state).toBe(STATE);
    if (!forkPolicy.devices) expect(yield* service.inspect).toBe(STATE);
  }),
);
