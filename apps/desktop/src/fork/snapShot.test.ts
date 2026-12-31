import { assert, it } from "@effect/vitest";
import { DEFAULT_CLIENT_SETTINGS, type ClientSettings } from "@t3tools/contracts/settings";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import { vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({
  register: vi.fn(() => true),
  settingsSet: vi.fn(),
}));

vi.mock("electron", () => ({
  BaseWindow: {},
  BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] },
  app: {},
  desktopCapturer: {},
  nativeImage: {},
  globalShortcut: { register: mocks.register, unregister: vi.fn() },
  screen: {},
  shell: {},
  systemPreferences: {
    getAnimationSettings: () => ({ shouldRenderRichAnimations: false }),
    getMediaAccessStatus: () => "granted",
    isTrustedAccessibilityClient: () => true,
  },
}));
vi.mock("../snapShot/SnapShotAccessibilityProcess.ts", () => ({
  makeSnapShotAccessibilityProcessPool: () => ({
    warm: vi.fn(),
    cool: vi.fn(),
    read: vi.fn(),
    close: vi.fn(),
  }),
}));
vi.mock("../snapShot/RegionSnapShot.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../snapShot/RegionSnapShot.ts")>()),
  makeRegionSnapShotPool: () => ({
    warm: vi.fn(),
    cool: vi.fn(),
    close: vi.fn(),
    capture: vi.fn(),
  }),
}));

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as MacPermissions from "../permissions/MacPermissions.ts";
import * as DesktopClientSettings from "../settings/DesktopClientSettings.ts";
import * as DesktopSnapShot from "../snapShot/DesktopSnapShot.ts";
import * as DesktopWindow from "../window/DesktopWindow.ts";

const stored: ClientSettings = {
  ...DEFAULT_CLIENT_SETTINGS,
  snapShotEnabled: true,
  snapShotIncludeAccessibility: false,
};

const layer = MacPermissions.layer.pipe(
  Layer.provideMerge(
    Layer.mergeAll(
      Layer.succeed(
        DesktopEnvironment.DesktopEnvironment,
        DesktopEnvironment.DesktopEnvironment.of({
          platform: "darwin",
          displayName: "t13z Code",
          stateDir: "/state",
          appRoot: "/repo",
          rootDir: "/repo",
          processArch: "arm64",
          linuxDesktopEntryName: "t13zcode.desktop",
          linuxApplicationsDir: "/test-data/applications",
        } as DesktopEnvironment.DesktopEnvironment["Service"]),
      ),
      Layer.succeed(
        DesktopClientSettings.DesktopClientSettings,
        DesktopClientSettings.DesktopClientSettings.of({
          get: Effect.succeedSome(stored),
          set: (settings) => Effect.sync(() => mocks.settingsSet(settings)),
        }),
      ),
      Layer.succeed(
        DesktopWindow.DesktopWindow,
        DesktopWindow.DesktopWindow.of({
          activate: Effect.void,
          prepareCaptureReveal: Effect.void,
          dispatchMenuAction: () => Effect.void,
          dispatchSnapShotEvent: () => Effect.void,
        } as unknown as DesktopWindow.DesktopWindow["Service"]),
      ),
      FileSystem.layerNoop({}),
      Path.layer,
      Layer.succeed(
        SecureRandom.SecureRandom,
        SecureRandom.make((size) => new Uint8Array(size)),
      ),
    ),
  ),
);

// The on state is upstream's, covered by `snapShot/DesktopSnapShot.test.ts`.
it.effect.skipIf(forkPolicy.snapShot)(
  "a stored Snap Shot setting registers no shortcut while Snap Shot is off",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const service = yield* DesktopSnapShot.make;
        yield* service.initialize;
        yield* service.configure(stored);

        assert.isFalse((yield* service.state).shortcutRegistered);
        assert.lengthOf(mocks.register.mock.calls, 0);
        // The stored value is read as off, never written back.
        assert.lengthOf(mocks.settingsSet.mock.calls, 0);
      }),
    ).pipe(Effect.provide(layer)),
);
