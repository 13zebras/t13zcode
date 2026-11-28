import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Clock from "effect/Clock";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as TestClock from "effect/testing/TestClock";

import { SourceControlProviderKind } from "@t3tools/contracts";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { fakeSourceControlDriverInstance } from "@t3tools/source-control-testing/fakeSourceControlDriver";

import { resolveRelayClientTracingConfig } from "../cloud/publicConfig.ts";
import * as ServerConfig from "../config.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as AnalyticsService from "../telemetry/AnalyticsService.ts";
import { getServerOwners } from "../telemetry/Identify.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import { CLOUD_LINKED_USER_ID } from "../cloud/config.ts";
import * as BuiltInDrivers from "../sourceControl/builtInDrivers.ts";
import * as SourceControlSignIn from "../sourceControl/SourceControlSignIn.ts";
import { BUILT_IN_SOURCE_CONTROL_DRIVER_LIST } from "../sourceControl/sourceControlDefinitions.ts";

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))("fork privacy", (it) => {
  it.effect("analytics reads no config or identity and starts no queue, timer or request", () =>
    Effect.gen(function* () {
      const configReads: Array<string> = [];
      const requests: Array<string> = [];
      let sleeps = 0;
      // The environment a fork user could set to turn upstream analytics on.
      const environment = ConfigProvider.fromUnknown({
        T3CODE_TELEMETRY_ENABLED: true,
        T3CODE_TELEMETRY_KEY: "phc_test_key",
        T3CODE_TELEMETRY_HOST: "http://localhost",
      });
      const clock = yield* Clock.Clock;
      const countingClock: Clock.Clock = {
        currentTimeMillisUnsafe: () => clock.currentTimeMillisUnsafe(),
        currentTimeMillis: clock.currentTimeMillis,
        currentTimeNanosUnsafe: () => clock.currentTimeNanosUnsafe(),
        currentTimeNanos: clock.currentTimeNanos,
        monotonicTimeNanosUnsafe: () => clock.monotonicTimeNanosUnsafe(),
        monotonicTimeNanos: clock.monotonicTimeNanos,
        sleep: (duration) => {
          sleeps += 1;
          return clock.sleep(duration);
        },
      };
      const analyticsLayer = AnalyticsService.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            ConfigProvider.layer(
              ConfigProvider.make((path) => {
                configReads.push(path.join("."));
                return environment.load(path);
              }),
            ),
            Layer.succeed(Clock.Clock, countingClock),
          ),
        ),
        Layer.provideMerge(
          ServerConfig.ServerConfig.layerTest(process.cwd(), { prefix: "t3-fork-analytics-off-" }),
        ),
        Layer.provide(
          Layer.mergeAll(
            Layer.succeed(HostProcess.Platform, "darwin"),
            Layer.succeed(HostProcess.Architecture, "arm64"),
            Layer.succeed(
              HttpClient.HttpClient,
              HttpClient.make((request) => {
                requests.push(request.url);
                return Effect.succeed(
                  HttpClientResponse.fromWeb(request, new Response(null, { status: 204 })),
                );
              }),
            ),
            ManagedPolicy.layerTest(),
          ),
        ),
      );

      const { recorded, identityWritten } = yield* Effect.gen(function* () {
        const analytics = yield* AnalyticsService.AnalyticsService;
        const recorded = yield* analytics.record("fork.test", { index: 1 });
        yield* analytics.recordOwners([{ source: "device", ownerId: "device-1" }], "client");
        yield* TestClock.adjust("1 minute");
        yield* analytics.flush;
        const { anonymousIdPath } = yield* ServerConfig.ServerConfig;
        const identityWritten = yield* (yield* FileSystem.FileSystem).exists(anonymousIdPath);
        return { recorded, identityWritten };
      }).pipe(Effect.provide(analyticsLayer));

      assert.isFalse(recorded);
      assert.deepEqual(configReads, []);
      assert.isFalse(identityWritten);
      assert.equal(sleeps, 0);
      assert.deepEqual(requests, []);
    }),
  );

  it.effect("startup reads no linked T3 Connect account for analytics", () =>
    Effect.gen(function* () {
      const secrets = yield* ServerSecretStore.ServerSecretStore;
      yield* secrets.set(CLOUD_LINKED_USER_ID, new TextEncoder().encode("user_connect"));
      assert.deepEqual(yield* getServerOwners, []);
    }).pipe(
      Effect.provide(
        Layer.provideMerge(
          ServerSecretStore.layer,
          ServerConfig.ServerConfig.layerTest(process.cwd(), { prefix: "t3-fork-owners-off-" }),
        ),
      ),
    ),
  );

  it("relay tracing stays off even when the environment supplies its endpoint", () => {
    assert.isNull(
      resolveRelayClientTracingConfig(
        {
          T3CODE_TELEMETRY_ENABLED: "true",
          T3CODE_RELAY_CLIENT_OTLP_TRACES_URL: "https://traces.example.test/v1/traces",
          T3CODE_RELAY_CLIENT_OTLP_TRACES_DATASET: "relay",
          T3CODE_RELAY_CLIENT_OTLP_TRACES_TOKEN: "token",
        },
        { tracesUrl: "", tracesDataset: "", tracesToken: "" },
      ),
    );
  });

  it.effect("the server never uses its GitHub login to check or star a repository", () =>
    Effect.gen(function* () {
      const calls: Array<string> = [];
      const github = BUILT_IN_SOURCE_CONTROL_DRIVER_LIST.find(({ kind }) => kind === "github");
      assert.isDefined(github);
      const layerDrivers = Layer.succeed(BuiltInDrivers.SourceControlDrivers, [
        {
          driver: { kind: github.kind, definition: github.definition },
          instance: {
            ...fakeSourceControlDriverInstance(github.kind),
            isRepositoryStarred: (_host, repository) =>
              Effect.sync(() => {
                calls.push(`starred ${repository}`);
                return true;
              }),
            starRepository: (_host, repository) =>
              Effect.sync(() => {
                calls.push(`star ${repository}`);
                return true;
              }),
          },
        },
      ]);
      const input = {
        provider: SourceControlProviderKind.make("github"),
        host: "github.com",
        repository: "pingdotgg/t3code",
      };

      const answers = yield* Effect.gen(function* () {
        const signIn = yield* SourceControlSignIn.SourceControlSignIn;
        return [yield* signIn.starred(input), yield* signIn.star(input)];
      }).pipe(Effect.provide(SourceControlSignIn.layer.pipe(Layer.provide(layerDrivers))));

      assert.deepEqual(answers, [false, false]);
      assert.deepEqual(calls, []);
    }),
  );
});
