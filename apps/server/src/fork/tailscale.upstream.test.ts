import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { vi } from "vite-plus/test";

import { commandsRunOnServerConfigRead } from "./tailscale.testkit.ts";

// Every switch on, as upstream ships.
vi.mock("@t3tools/shared/fork/policy", async (importOriginal) =>
  (await import("@t3tools/shared/fork/testing")).withUpstreamPolicy(await importOriginal()),
);

it.effect("with every switch on, a server config read runs `tailscale status`", () =>
  Effect.gen(function* () {
    const { commands, targets } = yield* commandsRunOnServerConfigRead;
    expect(commands).toEqual(["tailscale status --json"]);
    expect(targets).toEqual([{ kind: "mdns", host: "fork-test.local", username: "fork-user" }]);
  }),
);
