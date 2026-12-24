import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import { AuthSessionId } from "@t3tools/contracts/baseSchemas";
import {
  EnvironmentAuthenticatedAuth,
  EnvironmentAuthenticatedPrincipal,
  EnvironmentVoiceHttpApi,
} from "@t3tools/contracts/environmentHttp";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { SPEECH_STREAM_PATH } from "@t3tools/contracts/speech";
import { forkFeatureOffMessage } from "@t3tools/shared/fork/features";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as HttpRouter from "effect/http/HttpRouter";
import * as HttpServer from "effect/http/HttpServer";
import * as HttpApi from "effect/http-api/HttpApi";
import * as HttpApiBuilder from "effect/http-api/HttpApiBuilder";
import { vi } from "vite-plus/test";

import * as EnvironmentAuth from "../auth/EnvironmentAuth.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as CloudSpeech from "../speech/CloudSpeech.ts";
import * as LocalSpeechSynthesis from "../speech/LocalSpeechSynthesis.ts";
import * as MathSpeech from "../speech/MathSpeech.ts";
import * as OpenRouterSignIn from "../speech/OpenRouterSignIn.ts";
import * as SpeechSynthesisStreams from "../speech/synthesisStreams.ts";
import { speechHttpApiLayer } from "../speech/http.ts";
import * as SpeechModelStore from "../speech/SpeechModelStore.ts";
import * as SpeechService from "../speech/SpeechService.ts";
import { speechStreamRouteLayer } from "../speech/stream.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";

vi.mock("@t3tools/shared/fork/policy", async (load) =>
  (await import("@t3tools/shared/fork/testing")).withSwitchesOff(await load(), "voice"),
);

const VOICE_OFF = forkFeatureOffMessage("voice and dictation");
const decodeSessionId = Schema.decodeSync(AuthSessionId);

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))("voice turned off", (it) => {
  it.effect("does not advertise voice on a host that supports it", () =>
    Effect.gen(function* () {
      const descriptor = yield* Effect.gen(function* () {
        const environment = yield* ServerEnvironment.ServerEnvironment;
        return yield* environment.getDescriptor;
      }).pipe(
        Effect.provide(
          ServerEnvironment.layer.pipe(
            Layer.provide(ServerSecretStore.layer),
            Layer.provide(ServerSettings.layerTest()),
            Layer.provide(
              ServerConfig.layerTest(process.cwd(), { prefix: "t13z-voice-environment-" }),
            ),
          ),
        ),
        Effect.provideService(HostProcess.Platform, "darwin"),
        Effect.provideService(HostProcess.Architecture, "arm64"),
        Effect.provideService(HostProcess.LinuxLibc, "gnu"),
      );
      expect(descriptor.capabilities.voiceTranscription).toBe(forkPolicy.voice);
      expect(descriptor.capabilities.cloudVoiceTranscription).toBe(forkPolicy.voice);
    }),
  );

  it.effect("refuses the voice routes before they reach the speech service", () =>
    Effect.gen(function* () {
      const reached: string[] = [];
      const { handler, dispose } = HttpRouter.toWebHandler(
        HttpApiBuilder.layer(HttpApi.make("environment").add(EnvironmentVoiceHttpApi)).pipe(
          Layer.provide(speechHttpApiLayer),
          Layer.provide(
            Layer.succeed(EnvironmentAuthenticatedAuth, (effect) =>
              effect.pipe(
                Effect.provideService(EnvironmentAuthenticatedPrincipal, {
                  sessionId: decodeSessionId("voice-off-test"),
                  subject: "test",
                  method: "bearer-access-token",
                  scopes: new Set([AuthOrchestrationOperateScope]),
                }),
              ),
            ),
          ),
          Layer.provide(
            Layer.mock(SpeechService.SpeechService)({
              models: () => Effect.sync(() => (reached.push("models"), { models: [] })),
              downloadModel: () =>
                Effect.sync(() => (reached.push("download"), { models: [], cancelled: false })),
            }),
          ),
          Layer.provide(
            Layer.mergeAll(
              Layer.mock(CloudSpeech.CloudSpeech)({}),
              Layer.mock(ProviderRegistry.ProviderRegistry)({ getProviders: Effect.succeed([]) }),
              Layer.mock(ServerSettings.ServerSettingsService)({
                getSettings: Effect.succeed(DEFAULT_SERVER_SETTINGS),
              }),
              Layer.mock(TextGeneration.TextGeneration)({}),
              Layer.mock(OpenRouterSignIn.OpenRouterSignIn)({}),
              Layer.mock(MathSpeech.MathSpeech)({}),
              Layer.mock(ServerEnvironment.ServerEnvironment)({}),
              Layer.mock(LocalSpeechSynthesis.LocalSpeechSynthesis)({}),
              Layer.mock(SpeechSynthesisStreams.SpeechSynthesisStreams)({}),
            ),
          ),
          Layer.provide(HttpServer.layerServices),
          Layer.provide(NodeServices.layer),
        ),
        { disableLogger: true },
      );
      yield* Effect.addFinalizer(() => Effect.promise(dispose));
      const context = yield* Layer.build(NodeServices.layer);
      for (const [path, init] of [
        ["models", undefined],
        [
          "models/download",
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ modelId: "test" }),
          },
        ],
      ] as const) {
        const response = yield* Effect.promise(() =>
          handler(new Request(`http://localhost/api/voice/${path}`, init), context),
        );
        expect(response.status).toBe(500);
        expect(yield* Effect.promise(() => response.json())).toMatchObject({
          detail: VOICE_OFF,
        });
      }
      const callback = yield* Effect.promise(() =>
        handler(
          new Request("http://localhost/api/voice/cloud/openrouter/callback?state=s&code=c"),
          context,
        ),
      );
      expect(callback.status).toBe(403);
      expect(yield* Effect.promise(() => callback.text())).toBe(VOICE_OFF);
      expect(reached).toEqual([]);
    }),
  );

  it.effect("refuses the voice stream before it authenticates", () =>
    Effect.gen(function* () {
      const { handler, dispose } = HttpRouter.toWebHandler(
        speechStreamRouteLayer.pipe(
          Layer.provide(Layer.mock(EnvironmentAuth.EnvironmentAuth)({})),
          Layer.provide(Layer.mock(SpeechService.SpeechService)({})),
        ),
        { disableLogger: true },
      );
      yield* Effect.addFinalizer(() => Effect.promise(dispose));
      const response = yield* Effect.promise(() =>
        handler(new Request(`http://localhost${SPEECH_STREAM_PATH}`)),
      );
      expect(response.status).toBe(403);
      expect(yield* Effect.promise(() => response.text())).toBe(VOICE_OFF);
    }),
  );

  it.effect("never fetches a speech model", () =>
    Effect.gen(function* () {
      const requests: HttpClientRequest.HttpClientRequest[] = [];
      const client = HttpClient.make((request) =>
        Effect.sync(() => {
          requests.push(request);
          return HttpClientResponse.fromWeb(request, new Response(null, { status: 404 }));
        }),
      );
      const store = yield* SpeechModelStore.SpeechModelStore.pipe(
        Effect.provide(
          SpeechModelStore.layer.pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, client))),
        ),
      );
      const result = yield* Effect.result(
        store.download({
          id: "fixture/speech-model",
          revision: "a".repeat(40),
          filename: "model.gguf",
          size: 64,
          sha256: "0".repeat(64),
        }),
      );
      expect(result).toMatchObject({ _tag: "Failure" });
      expect(String(result._tag === "Failure" ? result.failure : "")).toContain(VOICE_OFF);
      expect(requests).toEqual([]);
    }).pipe(Effect.provide(ServerConfig.layerTest("/tmp", { prefix: "t13z-voice-store-" }))),
  );
});
