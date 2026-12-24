import { assert, describe, it } from "@effect/vitest";
import type { ClientActivityReportInput, HostPowerSnapshot } from "@t3tools/contracts/background";
import { AuthSessionId, ProjectId, RpcClientId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { vi } from "vite-plus/test";

import * as BackgroundPolicy from "../background/BackgroundPolicy.ts";
import * as HostPowerMonitor from "../background/HostPowerMonitor.ts";
import * as GitWorkflowService from "../git/GitWorkflowService.ts";
import * as ServerSettings from "../serverSettings.ts";
import { autoPullProjects } from "../serverRuntimeStartup.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import { mayRunAutomaticPull } from "./automaticPull.ts";

vi.mock("@t3tools/shared/fork/policy", async (load) =>
  (await import("@t3tools/shared/fork/testing")).withSwitchesOff(
    await load(),
    "automaticPullWithoutWindow",
  ),
);

const SESSION = AuthSessionId.make("session-1");
const CONNECTION = RpcClientId.make(1);

const hostPower = (suspended: boolean): HostPowerSnapshot => ({
  source: "unknown",
  idle: "unknown",
  idleSeconds: null,
  locked: "unknown",
  suspended,
  onBattery: "unknown",
  lowPowerMode: "unknown",
  thermalState: "unknown",
  stale: false,
  updatedAt: DateTime.makeUnsafe("1970-01-01T00:00:00.000Z"),
});

// A window open behind another app: it still renews its lease (backgroundActivityReporter.ts).
const lease = (now: DateTime.Utc): ClientActivityReportInput => ({
  clientId: "desktop-window",
  clientKind: "desktop-renderer",
  visible: false,
  focused: false,
  recentlyInteracted: false,
  scopes: [{ type: "provider-status" }],
  ttlMs: 45_000,
  observedAt: now,
});

function layerPolicy(suspended = false) {
  const host = Layer.effect(
    HostPowerMonitor.HostPowerMonitor,
    Effect.gen(function* () {
      const changes = yield* PubSub.sliding<HostPowerSnapshot>(1);
      return HostPowerMonitor.HostPowerMonitor.of({
        snapshot: Effect.succeed(hostPower(suspended)),
        report: () => Effect.void,
        streamChanges: Stream.fromPubSub(changes),
      });
    }),
  );
  return BackgroundPolicy.layer.pipe(Layer.provide(Layer.merge(host, ServerSettings.layerTest())));
}

// The pull itself is skipped; the read before it is the fetch under test.
const notOnDefaultBranch: GitVcsDriver.GitStatusDetails = {
  isRepo: true,
  hasOriginRemote: true,
  isDefaultBranch: false,
  branch: "feature",
  upstreamRef: null,
  hasWorkingTreeChanges: false,
  workingTree: { files: [], insertions: 0, deletions: 0 },
  hasUpstream: false,
  aheadCount: 0,
  behindCount: 0,
  aheadOfDefaultCount: 0,
};

/**
 * One tick of server start-up's `autoPullOnFetchInterval` loop with a nonzero interval, against
 * a project with automatic pull on. Returns how many `statusDetailsRemote` reads (each fetches the
 * project's upstream remote) it made.
 */
const tick = (allowWithoutWindow?: boolean) =>
  Effect.gen(function* () {
    const backgroundPolicy = yield* BackgroundPolicy.BackgroundPolicy;
    let statusReads = 0;
    const git = Layer.mock(GitVcsDriver.GitVcsDriver)({
      statusDetailsRemote: () =>
        Effect.sync(() => {
          statusReads += 1;
          return { ...notOnDefaultBranch, hasPrimaryRemote: true, defaultBranch: "main" };
        }),
    });
    if (yield* mayRunAutomaticPull(backgroundPolicy, allowWithoutWindow)) {
      yield* autoPullProjects([{ id: ProjectId.make("project"), workspaceRoot: "/project" }], {
        ...DEFAULT_SERVER_SETTINGS,
        defaultAutoPull: true,
      }).pipe(
        Effect.provide(Layer.mergeAll(git, Layer.mock(GitWorkflowService.GitWorkflowService)({}))),
      );
    }
    return statusReads;
  });

const reportLease = Effect.gen(function* () {
  const policy = yield* BackgroundPolicy.BackgroundPolicy;
  yield* policy.reportClientActivity(SESSION, CONNECTION, lease(yield* DateTime.now));
});

describe("automatic pull without a window (13Z-892)", () => {
  it.effect("switch off: no pull and no fetch without a lease, one with any live lease", () =>
    Effect.gen(function* () {
      assert.equal(yield* tick(), 0);

      yield* reportLease;
      assert.equal(yield* tick(), 1);

      // ws.ts removes a closed socket's leases.
      const policy = yield* BackgroundPolicy.BackgroundPolicy;
      yield* policy.removeRpcClient(SESSION, CONNECTION);
      assert.equal(yield* tick(), 0);

      yield* reportLease;
      yield* TestClock.adjust("46 seconds");
      assert.equal(yield* tick(), 0, "a lease no window renewed has expired");
    }).pipe(Effect.provide(layerPolicy())),
  );

  it.effect("switch on: pulls without a lease, as upstream does", () =>
    Effect.gen(function* () {
      assert.equal(yield* tick(true), 1);
    }).pipe(Effect.provide(layerPolicy())),
  );

  it.effect("either way, a host that forbids background work stops it", () =>
    Effect.gen(function* () {
      yield* reportLease;
      assert.equal(yield* tick(false), 0);
      assert.equal(yield* tick(true), 0);
    }).pipe(Effect.provide(layerPolicy(true))),
  );
});
