import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as Effect from "effect/Effect";
import { describe } from "@effect/vitest";
import { vi } from "vite-plus/test";

import {
  materializeMuseReplayWorkspace,
  MuseOrchestratorReplayHarness,
} from "../Adapters/MuseAdapterV2.testkit.ts";
import { itRunsReplayFixtures, runReplayFixture } from "./ProviderReplayFixtures.ts";

// The recordings hold upstream's instruction text; the fork's renamed text has its own tests.
vi.mock("@t3tools/shared/fork/agentText", async (importOriginal) =>
  (await import("@t3tools/shared/fork/testing")).withUpstreamAgentText(await importOriginal()),
);
vi.mock("@t3tools/provider-core/server/runtimeInstructions", async (importOriginal) =>
  (await import("@t3tools/shared/fork/testing")).withoutForkNameNote(await importOriginal()),
);

describe("Muse replay fixtures", () => {
  itRunsReplayFixtures("muse", (input) =>
    runReplayFixture({
      ...input,
      harness: MuseOrchestratorReplayHarness,
      materializeWorkspace: materializeMuseReplayWorkspace,
    }).pipe(Effect.provide(NodeCrypto.layerSecureRandom)),
  );
});
