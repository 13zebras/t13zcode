import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { assert, it } from "@effect/vitest";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as HttpClient from "effect/http/HttpClient";
import { vi } from "vite-plus/test";

import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as BackgroundPolicy from "../background/BackgroundPolicy.ts";
import * as EnvironmentKeys from "../cloud/environmentKeys.ts";
import * as NpmRelease from "../cloud/npmRelease.ts";
import { CLOUD_CLI_DESIRED_LINK_SECRET } from "../cloud/CliState.ts";
import * as CloudConfig from "../cloud/config.ts";
import {
  PUBLISH_AGENT_ACTIVITY_SECRET,
  RELAY_ENVIRONMENT_CREDENTIAL_SECRET,
  RELAY_ISSUER_SECRET,
  RELAY_URL_SECRET,
  readRelayConnection,
} from "../cloud/config.ts";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import { FEEDBACK_OFF_MESSAGE } from "../feedback/FeedbackReport.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as ThreadManagementService from "../orchestration-v2/ThreadManagementService.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as ProjectService from "../project/ProjectService.ts";
import * as AgentAwarenessRelay from "../relay/AgentAwarenessRelay.ts";
import { forkKeepsConnectOff } from "./connectSecrets.ts";

vi.mock("@t3tools/shared/fork/policy", async (load) =>
  (await import("@t3tools/shared/fork/testing")).withSwitchesOff(await load(), "updateTrackSwitch"),
);

const layerSecrets = ServerSecretStore.layer.pipe(
  Layer.provideMerge(ServerConfig.layerTest(process.cwd(), { prefix: "t3-fork-features-test-" })),
  Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer, FetchHttpClient.layer)),
);

// A copied profile's T3 Connect link, as the real install stored it.
const storeConnectLink = Effect.gen(function* () {
  const secrets = yield* ServerSecretStore.ServerSecretStore;
  const text = (value: string) => new TextEncoder().encode(value);
  yield* secrets.set(PUBLISH_AGENT_ACTIVITY_SECRET, text("true"));
  yield* secrets.set(RELAY_URL_SECRET, text("https://relay.example.test"));
  yield* secrets.set(RELAY_ISSUER_SECRET, text("https://relay.example.test"));
  yield* secrets.set(RELAY_ENVIRONMENT_CREDENTIAL_SECRET, text("credential-1"));
});

// Every call fails the test, so a relay that stays quiet never touches them.
const untouched = <S extends object>(name: string): S =>
  new Proxy({} as S, {
    get: (_target, key) =>
      key === "streamDomainEvents"
        ? Stream.empty
        : () => Effect.die(`${name}.${String(key)} must not run`),
  });

it.effect("turns the capabilities of switched-off features off", () =>
  Effect.gen(function* () {
    const environment = yield* ServerEnvironment.ServerEnvironment;
    yield* storeConnectLink;
    const { capabilities } = yield* environment.getDescriptor;

    assert.equal(capabilities.connectSessionRenewal === true, forkPolicy.cloudSignIn);
    assert.equal(capabilities.phoneAlertHold === true, forkPolicy.cloudSignIn);
    assert.equal(capabilities.previewTunnelSetting === true, forkPolicy.previewTunnel);
    assert.equal(capabilities.npmReleaseLookup === true, forkPolicy.updateTrackSwitch);
    assert.equal(capabilities.peerLinks === true, forkPolicy.remoteEnvironments);
    assert.equal(capabilities.linkClientPairing === true, forkPolicy.remoteEnvironments);
    assert.equal(capabilities.threadImport === true, forkPolicy.remoteEnvironments);
    assert.equal(capabilities.scratchHandoffGzip === true, forkPolicy.remoteEnvironments);
    assert.equal(capabilities.delegationClaims === true, forkPolicy.remoteEnvironments);
    assert.equal(capabilities.mcpApprovalCodes === true, forkPolicy.mcpForOtherApps);
    assert.equal(capabilities.mcpHostedApproval === true, forkPolicy.mcpForOtherApps);
    assert.equal(capabilities.agentActivityPublishing === true, !forkKeepsConnectOff);
  }).pipe(
    Effect.provide(
      ServerEnvironment.layer.pipe(
        Layer.provide(ServerSettings.layerTest()),
        Layer.provideMerge(layerSecrets),
      ),
    ),
  ),
);

it.effect("reads agent feedback off the disk as off while analytics is off", () =>
  Effect.gen(function* () {
    const { settingsPath } = yield* ServerConfig.ServerConfig;
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fileSystem.makeDirectory(path.dirname(settingsPath), { recursive: true });
    yield* fileSystem.writeFileString(settingsPath, '{"agentFeedback":{"mode":"auto"}}');

    const { agentFeedback } = yield* ServerSettings.readServerSettingsFromDisk;

    assert.equal(agentFeedback.mode, forkPolicy.productAnalytics ? "auto" : "off");
    // And what it then says points at no setting the fork hides.
    assert.equal(FEEDBACK_OFF_MESSAGE.includes("Settings"), forkPolicy.productAnalytics);
  }).pipe(Effect.provide(ManagedPolicy.layer.pipe(Layer.provideMerge(layerSecrets)))),
);

it.effect("looks up no npm release while the update track is fixed", () =>
  Effect.gen(function* () {
    const npm = yield* NpmRelease.make().pipe(
      Effect.provideService(ProcessRunner.ProcessRunner, {
        run: () => Effect.die("npm must not run"),
      }),
      Effect.provideService(
        HttpClient.HttpClient,
        HttpClient.make(() => Effect.die("the registry must not be asked")),
      ),
      Effect.provideService(HostProcess.Environment, { PATH: "" }),
    );
    const exit = yield* npm.get({ spec: "latest" }).pipe(Effect.exit);
    assert.equal(exit._tag === "Failure", !forkPolicy.updateTrackSwitch);
  }).pipe(Effect.provide(NodeServices.layer)),
);

it.effect.skipIf(!forkKeepsConnectOff)(
  "keeps a stored T3 Connect link on disk and sends nothing with it",
  () =>
    Effect.gen(function* () {
      const secrets = yield* ServerSecretStore.ServerSecretStore;
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      yield* storeConnectLink;
      const requests: Array<string> = [];
      const fetch: typeof globalThis.fetch = Object.assign(
        (input: Parameters<typeof globalThis.fetch>[0]) => {
          requests.push(String(input));
          return Promise.resolve(Response.json({ ok: true, deliveries: [] }));
        },
        { preconnect: () => {} },
      );
      const relay = yield* AgentAwarenessRelay.make.pipe(
        Effect.provide(EnvironmentKeys.layer),
        Effect.provideService(
          ThreadManagementService.ThreadManagementService,
          untouched<ThreadManagementService.ThreadManagementService["Service"]>("threads"),
        ),
        Effect.provideService(
          ProjectService.ProjectService,
          untouched<ProjectService.ProjectService["Service"]>("projects"),
        ),
        Effect.provideService(BackgroundPolicy.BackgroundPolicy, {
          ...untouched<BackgroundPolicy.BackgroundPolicy["Service"]>("background"),
          snapshot: Effect.die("background.snapshot must not run"),
        }),
        Effect.provideService(ServerSettings.ServerSettingsService, {
          ...untouched<ServerSettings.ServerSettingsService["Service"]>("settings"),
          getSettings: Effect.die("settings.getSettings must not run"),
        }),
        Effect.provideService(ServerEnvironment.ServerEnvironment, {
          getEnvironmentId: Effect.succeed(EnvironmentId.make("fork-relay-environment")),
          getDescriptor: Effect.die("the descriptor must not be read"),
        }),
        Effect.provideService(ServerEnvironment.ServerEnvironmentIdentity, {
          getEnvironmentId: Effect.succeed(EnvironmentId.make("fork-relay-environment")),
        }),
        Effect.provideService(FetchHttpClient.Fetch, fetch),
      );

      yield* relay.publishThread(ThreadId.make("fork-relay-thread"));
      yield* relay.drain;

      assert.deepEqual(requests, []);
      assert.isNull(yield* readRelayConnection);
      assert.isTrue(Option.isNone(yield* secrets.get(RELAY_ENVIRONMENT_CREDENTIAL_SECRET)));
      for (const name of [
        ...Object.values(CloudConfig).filter((value) => typeof value === "string"),
        CLOUD_CLI_DESIRED_LINK_SECRET,
        // Not exported from `CliTokenManager.ts`.
        "cloud-cli-oauth-token",
      ]) {
        yield* secrets.set(name, new TextEncoder().encode("stored"));
        assert.isTrue(Option.isNone(yield* secrets.get(name)), name);
      }
      // The key pair stays readable, so it is never regenerated over the stored one.
      const keyPair = yield* EnvironmentKeys.getOrCreateEnvironmentKeyPairFromSecretStore(secrets);
      assert.deepEqual(
        yield* EnvironmentKeys.getOrCreateEnvironmentKeyPairFromSecretStore(secrets),
        keyPair,
      );
      assert.isTrue(
        yield* fileSystem.exists(
          path.join(secrets.directory ?? "", `${RELAY_ENVIRONMENT_CREDENTIAL_SECRET}.bin`),
        ),
      );
    }).pipe(Effect.scoped, Effect.provide(layerSecrets)),
);
