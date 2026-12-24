// 13Z-892: the status poller's automatic `git fetch` runs only while a client is subscribed to a
// checkout's status and holds a lease for it, so it stops when the last window closes.
import { assert, describe, it } from "@effect/vitest";
import * as NodeServices from "@effect/platform-node/NodeServices";
import type { ClientActivityReportInput, HostPowerSnapshot } from "@t3tools/contracts/background";
import { AuthSessionId, RpcClientId } from "@t3tools/contracts/baseSchemas";
import type { VcsStatusLocalResult, VcsStatusRemoteResult } from "@t3tools/contracts/git";
import { SourceControlProviderKind } from "@t3tools/contracts/sourceControl";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";

import * as BackgroundPolicy from "../background/BackgroundPolicy.ts";
import * as HostPowerMonitor from "../background/HostPowerMonitor.ts";
import * as GitWorkflowService from "../git/GitWorkflowService.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as VcsAutomaticFetchInterval from "../vcs/VcsAutomaticFetchInterval.ts";
import * as VcsStatusBroadcaster from "../vcs/VcsStatusBroadcaster.ts";

const CWD = "/repo";
const SESSION = AuthSessionId.make("session-1");
const CONNECTION = RpcClientId.make(1);
const FETCH_INTERVAL = Duration.seconds(30);

const localStatus: VcsStatusLocalResult = {
  isRepo: true,
  sourceControlProvider: {
    kind: SourceControlProviderKind.make("github"),
    name: "GitHub",
    baseUrl: "https://github.com",
  },
  hasPrimaryRemote: true,
  isDefaultRef: false,
  refName: "feature/fetch",
  hasWorkingTreeChanges: false,
  workingTree: { files: [], insertions: 0, deletions: 0 },
};

const remoteStatus: VcsStatusRemoteResult = {
  hasUpstream: false,
  aheadCount: 0,
  behindCount: 0,
  pr: null,
};

const hostPower: HostPowerSnapshot = {
  source: "unknown",
  idle: "unknown",
  idleSeconds: null,
  locked: "unknown",
  suspended: false,
  onBattery: "unknown",
  lowPowerMode: "unknown",
  thermalState: "unknown",
  stale: true,
  updatedAt: DateTime.makeUnsafe("1970-01-01T00:00:00.000Z"),
};

// What the web client reports while its window is in front (backgroundActivityReporter.ts).
const foregroundLease = (now: DateTime.Utc): ClientActivityReportInput => ({
  clientId: "desktop-window",
  clientKind: "desktop-renderer",
  visible: true,
  focused: true,
  recentlyInteracted: true,
  scopes: [{ type: "provider-status" }, { type: "vcs-status", cwd: CWD }],
  ttlMs: 45_000,
  observedAt: now,
});

const layerHostPower = Layer.effect(
  HostPowerMonitor.HostPowerMonitor,
  Effect.gen(function* () {
    const changes = yield* PubSub.sliding<HostPowerSnapshot>(1);
    return HostPowerMonitor.HostPowerMonitor.of({
      snapshot: Effect.succeed(hostPower),
      report: () => Effect.void,
      streamChanges: Stream.fromPubSub(changes),
    });
  }),
);

/**
 * Upstream's own BackgroundPolicy and VcsStatusBroadcaster. Only git is faked: `readStatusPoll`
 * with `refreshUpstream` is where the poller's fetch runs (GitVcsDriverCore's
 * `refreshStatusUpstreamIfStale`). Each policy answer the poller gets is recorded, so a test
 * can wait for a poll that decided not to fetch instead of sleeping.
 */
function layerFor(fetches: Queue.Queue<void>, decisions: Queue.Queue<boolean>) {
  let reads = 0;
  const policy = Layer.effect(
    BackgroundPolicy.BackgroundPolicy,
    Effect.gen(function* () {
      const real = yield* BackgroundPolicy.make();
      return BackgroundPolicy.BackgroundPolicy.of({
        ...real,
        shouldRunScopeWork: (scope) =>
          real
            .shouldRunScopeWork(scope)
            .pipe(Effect.tap((decision) => Queue.offer(decisions, decision))),
      });
    }),
  ).pipe(Layer.provide(Layer.merge(layerHostPower, ServerSettings.layerTest())));

  const git = Layer.mock(GitWorkflowService.GitWorkflowService)({
    localStatus: () => Effect.succeed(localStatus),
    repositoryRoot: () => Effect.succeed(CWD),
    currentBranch: () => Effect.succeed(localStatus.refName),
    headPath: () => Effect.succeed(null),
    readStatusPoll: (_cwd, _branch, refreshUpstream) =>
      (refreshUpstream ? Queue.offer(fetches, undefined) : Effect.void).pipe(Effect.as(null)),
    // A status that changes on every read keeps upstream's idle back-off from skipping polls.
    remoteStatus: () => Effect.sync(() => ({ ...remoteStatus, aheadCount: (reads += 1) })),
    upstreamDivergence: () => Effect.succeed(null),
    readStatusRefreshRefs: () => Effect.succeed("refs"),
    invalidateLocalStatus: () => Effect.void,
    invalidateRemoteStatus: () => Effect.void,
    invalidateStatus: () => Effect.void,
  });

  return VcsStatusBroadcaster.layer.pipe(
    Layer.provideMerge(policy),
    Layer.provideMerge(NodeServices.layer),
    Layer.provide(git),
    Layer.provide(
      Layer.succeed(
        VcsAutomaticFetchInterval.VcsAutomaticFetchInterval,
        Effect.succeed(FETCH_INTERVAL),
      ),
    ),
  );
}

const withHarness = <A, E>(
  test: (queues: {
    readonly fetches: Queue.Queue<void>;
    readonly decisions: Queue.Queue<boolean>;
  }) => Effect.Effect<
    A,
    E,
    VcsStatusBroadcaster.VcsStatusBroadcaster | BackgroundPolicy.BackgroundPolicy | Scope.Scope
  >,
) =>
  Effect.gen(function* () {
    const fetches = yield* Queue.unbounded<void>();
    const decisions = yield* Queue.unbounded<boolean>();
    return yield* test({ fetches, decisions }).pipe(Effect.provide(layerFor(fetches, decisions)));
  });

/** Opens a status subscription like the git actions control and waits for its snapshot. */
const subscribe = Effect.fn("subscribe")(function* (scope: Scope.Scope) {
  const broadcaster = yield* VcsStatusBroadcaster.VcsStatusBroadcaster;
  const snapshot = yield* Queue.unbounded<void>();
  yield* Stream.runForEach(broadcaster.streamStatus({ cwd: CWD }), (event) =>
    event._tag === "snapshot" ? Queue.offer(snapshot, undefined) : Effect.void,
  ).pipe(Effect.forkIn(scope));
  yield* Queue.take(snapshot);
});

const reportLease = Effect.gen(function* () {
  const policy = yield* BackgroundPolicy.BackgroundPolicy;
  yield* policy.reportClientActivity(SESSION, CONNECTION, foregroundLease(yield* DateTime.now));
});

const nextPoll = TestClock.adjust(FETCH_INTERVAL);

describe("automatic git fetch without a window (13Z-892)", () => {
  it.effect("stops when the connection's lease is removed and resumes with a new lease", () =>
    withHarness(({ fetches, decisions }) =>
      Effect.gen(function* () {
        const policy = yield* BackgroundPolicy.BackgroundPolicy;
        yield* reportLease;
        yield* subscribe(yield* Scope.make());
        // A new subscription with nothing cached reads the remote once, lease or not.
        yield* Queue.take(fetches);

        yield* nextPoll;
        assert.isTrue(yield* Queue.take(decisions));
        yield* Queue.take(fetches);

        // ws.ts removes a closed socket's leases.
        yield* policy.removeRpcClient(SESSION, CONNECTION);
        for (let poll = 0; poll < 3; poll += 1) {
          yield* nextPoll;
          assert.isFalse(yield* Queue.take(decisions));
        }
        assert.equal(yield* Queue.size(fetches), 0);

        yield* reportLease;
        yield* nextPoll;
        assert.isTrue(yield* Queue.take(decisions));
        yield* Queue.take(fetches);
      }),
    ),
  );

  it.effect("stops once an unrenewed lease expires, even while the subscription stays open", () =>
    withHarness(({ fetches, decisions }) =>
      Effect.gen(function* () {
        yield* reportLease;
        yield* subscribe(yield* Scope.make());
        yield* Queue.take(fetches);

        yield* nextPoll; // 30 s: the 45 s lease is still active
        assert.isTrue(yield* Queue.take(decisions));
        yield* Queue.take(fetches);

        yield* nextPoll; // 60 s: expired, and no window renewed it
        assert.isFalse(yield* Queue.take(decisions));
        yield* nextPoll;
        assert.isFalse(yield* Queue.take(decisions));
        assert.equal(yield* Queue.size(fetches), 0);
      }),
    ),
  );

  it.effect("stops when the subscription ends and resumes when a window subscribes again", () =>
    withHarness(({ fetches, decisions }) =>
      Effect.gen(function* () {
        yield* reportLease;
        const window = yield* Scope.make();
        yield* subscribe(window);
        yield* Queue.take(fetches);

        // Closing the window's socket ends its subscriptions; the lease is left in place here
        // to show the subscription alone holds the poller.
        yield* Scope.close(window, Exit.void);
        for (let poll = 0; poll < 3; poll += 1) {
          yield* reportLease;
          yield* nextPoll;
        }
        assert.equal(yield* Queue.size(decisions), 0);
        assert.equal(yield* Queue.size(fetches), 0);

        // A reopened window reports its lease and subscribes again; a fetch follows within one
        // interval.
        yield* reportLease;
        yield* subscribe(yield* Scope.make());
        yield* nextPoll;
        assert.isTrue(yield* Queue.take(decisions));
        yield* Queue.take(fetches);
      }),
    ),
  );
});
