import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";

import * as DesktopConfig from "../app/DesktopConfig.ts";
import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as DesktopAppSettings from "./DesktopAppSettings.ts";

const layerSettings = (baseDir: string) =>
  DesktopAppSettings.layer.pipe(
    Layer.provideMerge(
      DesktopEnvironment.layer({
        dirname: "/repo/apps/desktop/src",
        homeDirectory: baseDir,
        platform: "darwin",
        processArch: "arm64",
        appVersion: "0.0.17",
        appPath: "/repo",
        isPackaged: true,
        resourcesPath: "/missing/resources",
        runningUnderArm64Translation: false,
      }).pipe(Layer.provide(DesktopConfig.layerTest({ T3CODE_HOME: baseDir }))),
    ),
    Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
  );

// A copied profile's settings, saved by a T3 Code build with every feature on.
const copiedProfile = {
  serverExposureMode: "network-accessible",
  tailscaleServeEnabled: true,
  updateChannel: "nightly",
  updateChannelConfiguredByUser: true,
} as const;

it.effect("keeps stored remote and update settings in the file and clamps them in use", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const baseDir = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t3-desktop-fork-" });
    yield* Effect.gen(function* () {
      const environment = yield* DesktopEnvironment.DesktopEnvironment;
      const settings = yield* DesktopAppSettings.DesktopAppSettings;
      yield* fileSystem.makeDirectory(environment.stateDir, { recursive: true });
      yield* fileSystem.writeFileString(
        environment.desktopSettingsPath,
        `${JSON.stringify(copiedProfile)}\n`,
      );

      const loaded = yield* settings.load;
      yield* settings.setMainWindowBounds({ x: 10, y: 20, width: 800, height: 600 }, false);
      const written = JSON.parse(
        yield* fileSystem.readFileString(environment.desktopSettingsPath),
      ) as Record<string, unknown>;

      assert.deepInclude(written, copiedProfile);
      assert.deepEqual(written.mainWindowBounds, { x: 10, y: 20, width: 800, height: 600 });
      assert.equal(loaded.serverExposureMode === "network-accessible", forkPolicy.networkAccess);
      assert.equal(loaded.tailscaleServeEnabled, forkPolicy.tailscaleServe);
      assert.equal(loaded.updateChannel === "nightly", forkPolicy.updateTrackSwitch);
      assert.equal(loaded.updateChannelConfiguredByUser, forkPolicy.updateTrackSwitch);
    }).pipe(Effect.provide(layerSettings(baseDir)));
  }).pipe(Effect.provide(NodeServices.layer), Effect.scoped),
);
