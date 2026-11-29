import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { afterEach, vi } from "vite-plus/test";

import { mergeProviderInstanceEnvironment } from "@t3tools/provider-core/server/instanceEnvironment";
import * as HostProcess from "@t3tools/shared/HostProcess";

import { codexExecLaunchArgs } from "../provider/codexLaunchArgs.ts";
import { mergeClaudeProcessEnvironment } from "../provider/Drivers/ClaudeHome.ts";

const telemetry = vi.hoisted(() => ({ on: false }));

vi.mock(import("@t3tools/shared/fork/policy"), async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    forkPolicy: {
      ...original.forkPolicy,
      get providerTelemetry() {
        return telemetry.on;
      },
    },
  };
});

afterEach(() => {
  telemetry.on = false;
});

const claudeOptOuts = {
  DISABLE_ERROR_REPORTING: "1",
  CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY: "1",
};

const merge = (...args: Parameters<typeof mergeProviderInstanceEnvironment>) =>
  mergeProviderInstanceEnvironment(...args).pipe(
    Effect.provideService(HostProcess.HomeDirectory, "/home/ada"),
    Effect.provideService(HostProcess.Platform, "darwin"),
  );

it.layer(NodeServices.layer)("fork provider telemetry opt-outs", (it) => {
  describe("mergeProviderInstanceEnvironment", () => {
    it.effect("adds Claude's and Pi's opt-outs to every provider process environment", () =>
      Effect.gen(function* () {
        const host = { PATH: "/usr/bin" };
        expect(yield* merge(undefined, host)).toEqual({
          PATH: "/usr/bin",
          ...claudeOptOuts,
          PI_TELEMETRY: "0",
        });
        expect(
          yield* merge([{ name: "CUSTOM", value: "x", sensitive: false }], host),
        ).toMatchObject({ CUSTOM: "x", ...claudeOptOuts, PI_TELEMETRY: "0" });
        expect(host).toEqual({ PATH: "/usr/bin" });
      }),
    );

    it.effect("keeps a value the host environment sets, even an empty one", () =>
      Effect.gen(function* () {
        const environment = yield* merge(undefined, {
          CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY: "",
          PI_TELEMETRY: "1",
        });
        expect(environment.CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY).toBe("");
        expect(environment.PI_TELEMETRY).toBe("1");
        expect(environment.DISABLE_ERROR_REPORTING).toBe("1");
      }),
    );

    it.effect("keeps a value the provider instance's environment settings set", () =>
      Effect.gen(function* () {
        const environment = yield* merge(
          [
            { name: "DISABLE_ERROR_REPORTING", value: "", sensitive: false },
            { name: "PI_TELEMETRY", value: "true", sensitive: false },
          ],
          { DISABLE_ERROR_REPORTING: "1" },
        );
        expect(environment.DISABLE_ERROR_REPORTING).toBe("");
        expect(environment.PI_TELEMETRY).toBe("true");
        expect(environment.CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY).toBe("1");
        expect(environment).not.toHaveProperty("DISABLE_TELEMETRY");
      }),
    );

    it.effect("adds nothing with the switch on", () =>
      Effect.gen(function* () {
        telemetry.on = true;
        expect(yield* merge(undefined, { PATH: "/usr/bin" })).toEqual({ PATH: "/usr/bin" });
        expect(
          yield* merge([{ name: "CUSTOM", value: "x", sensitive: false }], { PATH: "/usr/bin" }),
        ).toEqual({ PATH: "/usr/bin", CUSTOM: "x" });
      }),
    );
  });

  describe("Claude's process environment", () => {
    it.effect(
      "carries the opt-outs into the env the Agent SDK and provider checks spawn with",
      () =>
        Effect.gen(function* () {
          const fileSystem = yield* FileSystem.FileSystem;
          const homePath = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-claude-home-" });
          expect(
            yield* mergeClaudeProcessEnvironment({ homePath, enabled: true }, undefined, {
              KEEP: "1",
            }),
          ).toMatchObject({ KEEP: "1", ...claudeOptOuts });
          expect(
            yield* mergeClaudeProcessEnvironment(
              { homePath, enabled: true },
              [{ name: "CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY", value: "", sensitive: false }],
              { KEEP: "1" },
            ),
          ).toMatchObject({
            CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY: "",
            DISABLE_ERROR_REPORTING: "1",
          });

          telemetry.on = true;
          const environment = yield* mergeClaudeProcessEnvironment(
            { homePath, enabled: true },
            undefined,
            {
              KEEP: "1",
            },
          );
          for (const name of Object.keys(claudeOptOuts))
            expect(environment).not.toHaveProperty(name);
        }),
    );
  });

  describe("codex exec launch args", () => {
    it.effect("turn analytics off before the instance's launch args, so theirs win", () =>
      Effect.sync(() => {
        expect(codexExecLaunchArgs("")).toEqual(["-c", "analytics.enabled=false"]);
        expect(codexExecLaunchArgs("-c analytics.enabled=true --strict-config")).toEqual([
          "-c",
          "analytics.enabled=false",
          "-c",
          "analytics.enabled=true",
          "--strict-config",
        ]);

        telemetry.on = true;
        expect(codexExecLaunchArgs("--strict-config")).toEqual(["--strict-config"]);
      }),
    );
  });
});
