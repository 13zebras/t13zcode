import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_CLIENT_SETTINGS, DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { useLayoutEffect } from "react";
import { expect, it, vi } from "vite-plus/test";

import { getDesktopSnapShotBridge } from "../lib/desktopSnapShot";
import { chooseAudioDestination, chooseTranscriptCleanup } from "../speech/voiceConsent";
import { useEnvironmentSpeechInput } from "../speech/useEnvironmentSpeechInput";
import { render, stubGlobal } from "../../test/render";

const ENV = "thread-env";

const mocks = vi.hoisted(() => ({
  voice: undefined as unknown as { readonly available: boolean },
}));

vi.mock("../components/sidebar/mainAppLocation", () => ({
  useCloseAppModal: () => () => Promise.resolve(),
}));
vi.mock("../state/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../state/session")>()),
  useEnvironmentScope: () => true,
  usePreparedConnection: (environmentId: string | null) =>
    environmentId ? Option.some({ environmentId, label: environmentId }) : Option.none(),
}));
vi.mock("../state/environments", () => ({
  usePrimaryEnvironmentId: () => ENV,
  useEnvironment: (environmentId: string | null) =>
    environmentId
      ? {
          environmentId,
          serverConfig: {
            environment: {
              capabilities: { voiceTranscription: true, cloudVoiceTranscription: false },
            },
          },
        }
      : null,
}));
vi.mock("../hooks/useSettings", () => ({
  updateClientSettings: vi.fn(),
  getClientSettings: () => DEFAULT_CLIENT_SETTINGS,
  isClientSettingsHydrated: () => true,
  useClientSettingsHydrated: () => true,
  useClientSettings: (selector?: (settings: Record<string, unknown>) => unknown) =>
    selector ? selector(DEFAULT_CLIENT_SETTINGS) : DEFAULT_CLIENT_SETTINGS,
  useEnvironmentSettings: (_: string, selector: (settings: Record<string, unknown>) => unknown) =>
    selector(DEFAULT_SERVER_SETTINGS),
}));
vi.mock("../speech/runEnvironmentSpeech", () => ({ runEnvironmentSpeech: Effect.runPromise }));
vi.mock("../speech/appleSpeech", () => ({ useAppleSpeechLocales: () => [] }));
vi.mock("@t3tools/client-runtime/voice-input", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@t3tools/client-runtime/voice-input")>()),
  getEnvironmentSpeechStatus: () =>
    Effect.succeed({ supported: true, state: "ready", modelId: "test-model" }),
}));

function Probe() {
  const value = useEnvironmentSpeechInput({
    environmentId: ENV as EnvironmentId,
    ownerKey: "draft",
    readDraft: () => ({ text: "", selection: { start: 0, end: 0 } }),
    commitDraft: () => {},
  });
  useLayoutEffect(() => {
    mocks.voice = value;
  });
  return null;
}

it("hides the microphone and the dictation shortcut while voice is off", async () => {
  chooseAudioDestination(null);
  chooseTranscriptCleanup(false);
  await using _screen = await render(<Probe />);
  // The composer mic, every text field mic and the dictation shortcut gate on this.
  expect(mocks.voice.available).toBe(forkPolicy.voice);
});

it("gives the web app no Snap Shot bridge while Snap Shot is off", () => {
  using _bridge = stubGlobal("desktopBridge", { onMenuAction: () => () => {} });
  expect(getDesktopSnapShotBridge() !== undefined).toBe(forkPolicy.snapShot);
});
