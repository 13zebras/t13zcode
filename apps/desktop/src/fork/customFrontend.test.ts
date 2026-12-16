import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import { vi } from "vite-plus/test";

import * as DesktopCustomFrontend from "../app/DesktopCustomFrontend.ts";
import * as ElectronDialog from "../electron/ElectronDialog.ts";
import * as DesktopAppSettings from "../settings/DesktopAppSettings.ts";
import * as DesktopWindow from "../window/DesktopWindow.ts";

vi.mock("@t3tools/shared/fork/policy", async (load) =>
  (await import("@t3tools/shared/fork/testing")).withSwitchesOff(await load(), "customFrontend"),
);

it.effect("a saved custom frontend is never loaded while customFrontend is off", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const directory = yield* fs.realPath(yield* fs.makeTempDirectoryScoped());
    yield* fs.writeFileString(`${directory}/index.html`, "custom");
    const settings = Layer.mock(DesktopAppSettings.DesktopAppSettings, {
      get: Effect.succeed({
        ...DesktopAppSettings.DEFAULT_DESKTOP_SETTINGS,
        customFrontend: { directory },
      }),
    });
    yield* Effect.gen(function* () {
      const frontend = yield* DesktopCustomFrontend.DesktopCustomFrontend;
      yield* frontend.start;
      assert.isUndefined(frontend.current());
    }).pipe(
      Effect.provide(
        DesktopCustomFrontend.layer.pipe(
          Layer.provideMerge(settings),
          Layer.provideMerge(
            Layer.mock(DesktopWindow.DesktopWindow, { runMainContentsCommand: () => Effect.void }),
          ),
          Layer.provideMerge(Layer.mock(ElectronDialog.ElectronDialog, {})),
          Layer.provideMerge(NodeServices.layer),
        ),
      ),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
