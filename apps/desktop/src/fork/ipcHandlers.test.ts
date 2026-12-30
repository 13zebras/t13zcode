import { assert, it } from "@effect/vitest";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { vi } from "vite-plus/test";

vi.mock("electron", () => ({}));
vi.mock("../ipc/methods/notificationBadge.ts", () => ({
  installNotificationBadge: () => Effect.void,
}));
vi.mock("../ipc/methods/preview.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../ipc/methods/preview.ts")>()),
  installPreviewEventForwarding: () => Effect.void,
}));
vi.mock("../ipc/methods/window.ts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../ipc/methods/window.ts")>()),
  installRelayTelemetryEnabled: () => Effect.void,
}));

import * as DesktopThreadNotifications from "../app/DesktopThreadNotifications.ts";
import * as DesktopIpc from "../ipc/DesktopIpc.ts";
import { installDesktopIpcHandlers } from "../ipc/DesktopIpcHandlers.ts";
import * as AppleSpeechIpc from "../ipc/methods/appleSpeech.ts";
import * as SnapShotIpc from "../ipc/methods/snapShot.ts";
import { restartAudioService } from "../ipc/methods/window.ts";

const channelsOf = (methods: object) =>
  Object.values(methods).flatMap((method: unknown) =>
    typeof method === "object" && method !== null && "channel" in method
      ? [String(method.channel)]
      : [],
  );

it.effect("registers Snap Shot and voice handlers only while their switches are on", () =>
  Effect.gen(function* () {
    const registered = new Set<string>();
    const record = (method: { readonly channel: string }) =>
      Effect.sync(() => void registered.add(method.channel));
    // oxlint-disable-next-line effecttsgo/unsafe-effect-type-assertion -- the recorder never runs a handler, so their services are never used.
    const install = installDesktopIpcHandlers() as Effect.Effect<
      void,
      Effect.Error<ReturnType<typeof installDesktopIpcHandlers>>,
      DesktopIpc.DesktopIpc
    >;
    yield* install.pipe(
      Effect.provide(
        Layer.mergeAll(
          Layer.mock(DesktopIpc.DesktopIpc)({ handle: record, handleSync: record }),
          Layer.mock(DesktopThreadNotifications.DesktopThreadNotifications)({
            register: Effect.void,
          }),
        ),
      ),
    );

    const snapShot = channelsOf(SnapShotIpc);
    const voice = [...channelsOf(AppleSpeechIpc), restartAudioService.channel];
    assert.isAbove(snapShot.length, 10);
    assert.lengthOf(voice, 4);
    for (const channel of snapShot) assert.equal(registered.has(channel), forkPolicy.snapShot);
    for (const channel of voice) assert.equal(registered.has(channel), forkPolicy.voice);
    // Unrelated handlers still register.
    assert.isAbove(registered.size, 40);
  }),
);
