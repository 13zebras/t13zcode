import { describe, expect, it } from "@effect/vitest";
import { forkPolicy } from "@t3tools/shared/fork/policy";

import { filterForkVisibleTests, isHiddenForkTest } from "./hiddenTests.ts";

describe("hiddenTests", () => {
  it("skips tests inside disabled features, hidden providers, and hidden source-control hosts", () => {
    const files = [
      "apps/server/src/cloud/ConnectReachability.test.ts",
      "apps/server/src/cloud/ConnectRenewal.test.ts",
      "apps/server/src/relay/AgentAwarenessRelay.test.ts",
      "apps/server/replays/Muse.replay.test.ts",
      "packages/provider-cursor/src/server/adapter.test.ts",
      "packages/source-control-bitbucket/src/server/BitbucketApi.test.ts",
      "apps/desktop/src/snapShot/DesktopSnapShot.test.ts",
      "apps/desktop/src/fork/snapShot.test.ts",
      "apps/server/src/mcp/McpHttpServer.fork.test.ts",
      "apps/server/src/orchestration-v2/Orchestrator.test.ts",
      "apps/web/src/components/CommandPalette.browser.test.tsx",
      "packages/source-control-github/src/server/GitHubSourceControlProvider.test.ts",
    ];
    const result = filterForkVisibleTests(files, true);
    expect(result.skipped).toEqual([
      "apps/server/src/cloud/ConnectReachability.test.ts",
      "apps/server/src/cloud/ConnectRenewal.test.ts",
      "apps/server/src/relay/AgentAwarenessRelay.test.ts",
      "apps/server/replays/Muse.replay.test.ts",
      "packages/provider-cursor/src/server/adapter.test.ts",
      "packages/source-control-bitbucket/src/server/BitbucketApi.test.ts",
      "apps/desktop/src/snapShot/DesktopSnapShot.test.ts",
    ]);
    expect(result.kept).toEqual([
      "apps/desktop/src/fork/snapShot.test.ts",
      "apps/server/src/mcp/McpHttpServer.fork.test.ts",
      "apps/server/src/orchestration-v2/Orchestrator.test.ts",
      "apps/web/src/components/CommandPalette.browser.test.tsx",
      "packages/source-control-github/src/server/GitHubSourceControlProvider.test.ts",
    ]);
  });

  it("keeps everything when skipHidden is false or when the switch is turned on", () => {
    expect(
      filterForkVisibleTests(["apps/server/src/cloud/ConnectReachability.test.ts"], false),
    ).toEqual({
      kept: ["apps/server/src/cloud/ConnectReachability.test.ts"],
      skipped: [],
    });
    expect(
      isHiddenForkTest("apps/server/src/cloud/ConnectReachability.test.ts", {
        policy: { ...forkPolicy, cloudSignIn: true },
      }),
    ).toBe(false);
    expect(
      isHiddenForkTest("packages/provider-cursor/src/server/adapter.test.ts", {
        providerDrivers: ["cursor"],
      }),
    ).toBe(false);
  });
});
