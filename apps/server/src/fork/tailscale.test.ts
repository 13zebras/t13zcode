import { expect, it } from "@effect/vitest";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Effect from "effect/Effect";

import { commandsRunOnServerConfigRead } from "./tailscale.testkit.ts";

it.effect("a server config read runs `tailscale` only with network access", () =>
  Effect.gen(function* () {
    const { commands, targets } = yield* commandsRunOnServerConfigRead;
    if (forkPolicy.networkAccess) {
      expect(commands).toContain("tailscale status --json");
      expect(targets).toEqual([{ kind: "mdns", host: "fork-test.local", username: "fork-user" }]);
    } else {
      expect(commands).toEqual([]);
      expect(targets).toEqual([]);
    }
  }),
);
