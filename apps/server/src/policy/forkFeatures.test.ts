import { assert, it } from "@effect/vitest";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as PlatformError from "effect/PlatformError";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as NetService from "@t3tools/shared/Net";

import * as ManagedLimits from "./managedLimits.ts";

// Without a managed policy file, only the fork's switches decide.
const noPolicy = { document: undefined };

it("lets remote clients and T3 Connect in only while their switches are on", () => {
  assert.equal(ManagedLimits.allowsRemoteClients(noPolicy), forkPolicy.networkAccess);
  assert.equal(
    ManagedLimits.allowsConnect(noPolicy),
    forkPolicy.cloudSignIn && forkPolicy.networkAccess,
  );
  assert.isTrue(ManagedLimits.allowsAuthPolicy(noPolicy, "loopback-browser"));
  assert.isTrue(ManagedLimits.allowsAuthPolicy(noPolicy, "desktop-managed-local"));
});

it.effect("listens beyond this machine only while network access is on", () =>
  Effect.gen(function* () {
    const exit = yield* ManagedLimits.checkServerReachability(noPolicy, {
      authPolicy: "remote-reachable",
      host: "0.0.0.0",
      tailscaleServeEnabled: false,
    }).pipe(Effect.exit);
    assert.equal(Exit.isSuccess(exit), forkPolicy.networkAccess);
    const local = yield* ManagedLimits.checkServerReachability(noPolicy, {
      authPolicy: "loopback-browser",
      host: undefined,
      tailscaleServeEnabled: false,
    });
    assert.equal(local, "127.0.0.1");
  }),
);

it.effect("starts Tailscale Serve only while its switch and network access are on", () =>
  Effect.gen(function* () {
    const exit = yield* ManagedLimits.checkServerReachability(noPolicy, {
      authPolicy: "loopback-browser",
      host: undefined,
      tailscaleServeEnabled: true,
    }).pipe(Effect.exit);
    assert.equal(Exit.isSuccess(exit), forkPolicy.tailscaleServe && forkPolicy.networkAccess);
  }),
);

it.effect("leaves Tailscale Serve alone at start unless a managed policy file forbids it", () =>
  Effect.gen(function* () {
    const tailscaleCalls: Array<string> = [];
    const close = (policy: Parameters<typeof ManagedLimits.closeTailscaleServeTo>[0]) =>
      ManagedLimits.closeTailscaleServeTo(policy, { host: "127.0.0.1", port: 3773 }).pipe(
        Effect.provideService(NetService.NetService, {
          ...NetService.make(),
          canListenOnHost: () => Effect.succeed(true),
        }),
        // Tailscale is not installed, so the check finds nothing to close.
        Effect.provideService(
          ChildProcessSpawner.ChildProcessSpawner,
          ChildProcessSpawner.make(() => {
            tailscaleCalls.push("tailscale");
            return Effect.fail(
              PlatformError.systemError({
                _tag: "NotFound",
                module: "ChildProcess",
                method: "spawn",
              }),
            );
          }),
        ),
      );

    yield* close(noPolicy);
    assert.deepEqual(tailscaleCalls, []);

    yield* close({
      document: {
        schemaVersion: 1,
        organization: "Example Corp",
        limits: { clients: ["desktop", "local-browser"] },
      },
    });
    assert.isNotEmpty(tailscaleCalls);
  }),
);
