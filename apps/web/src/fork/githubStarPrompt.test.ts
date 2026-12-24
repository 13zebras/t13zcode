import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";

vi.mock("@t3tools/shared/fork/policy", async (load) =>
  (await import("@t3tools/shared/fork/testing")).withSwitchesOff(await load(), "githubStarPrompt"),
);

const { add, runAtomCommand } = vi.hoisted(() => ({
  add: vi.fn(),
  runAtomCommand: vi.fn(async () => ({ _tag: "Success", value: false })),
}));
vi.mock("../components/ui/toast", () => ({
  toastManager: { add, update: vi.fn(), close: vi.fn() },
}));
vi.mock("@t3tools/client-runtime/state/runtime", () => ({ runAtomCommand }));
vi.mock("../hooks/useSettings", () => ({
  ensureClientSettingsHydrated: vi.fn(),
  getClientSettings: () => ({}),
  isClientSettingsHydrated: () => true,
  persistClientSettingsUpdate: vi.fn(),
  subscribeClientSettings: () => () => {},
  subscribeClientSettingsHydration: () => () => {},
}));
vi.mock("../rpc/atomRegistry", () => ({ appAtomRegistry: {} }));
vi.mock("../connection/catalog", () => ({ environmentCatalog: {} }));
vi.mock("../state/server", () => ({ serverEnvironment: {} }));
vi.mock("../state/session", () => ({
  environmentSession: {},
  sessionHasScope: () => false,
}));
vi.mock("../state/sourceControl", () => ({ sourceControlEnvironment: {} }));
vi.mock("../localApi", () => ({ readLocalApi: () => undefined }));

it("never asks the server about a GitHub star or shows the prompt, however many prompts are sent", async () => {
  const store = new Map([["t3code:github-star-prompt:sent", "10"]]);
  vi.stubGlobal("document", { hasFocus: () => true, activeElement: null });
  vi.stubGlobal("window", {
    addEventListener: () => {},
    removeEventListener: () => {},
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
    },
  });
  const { recordPromptSent } = await import("../components/GitHubStarPrompt");

  // Upstream shows the toast once the page has been idle for 30 seconds.
  vi.useFakeTimers();
  for (let sent = 0; sent < 10; sent++) {
    const recorded = recordPromptSent(EnvironmentId.make("environment-1"));
    await vi.advanceTimersByTimeAsync(30_000);
    await recorded;
  }
  vi.useRealTimers();

  expect(runAtomCommand).not.toHaveBeenCalled();
  expect(add).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
