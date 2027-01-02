import { describe, expect, it } from "vite-plus/test";

import { WS_METHODS } from "@t3tools/contracts/rpc";
import {
  forkFeatureOffMessage,
  forkRefusedRpcMethod,
  forkKeepsProvider,
  forkKeepsSourceControlHost,
  forkProviderOffReason,
  withForkFeatureSettings,
  withoutForkCloudConfig,
} from "@t3tools/shared/fork/features";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import { withUpstreamPolicy } from "@t3tools/shared/fork/testing";

// Called only from the Pull requests page, the pull request and linked-items panels and review
// guides.
const PULL_REQUEST_PAGE_METHODS = [
  WS_METHODS.pullRequestsListStats,
  WS_METHODS.pullRequestsReviewGuide,
  WS_METHODS.pullRequestsGenerateReviewGuide,
  WS_METHODS.pullRequestsThreadComments,
  WS_METHODS.pullRequestsDiffFileContents,
  WS_METHODS.pullRequestsFilesViewed,
  WS_METHODS.pullRequestsSetFilesViewed,
  WS_METHODS.pullRequestsUpdate,
  WS_METHODS.pullRequestsComment,
  WS_METHODS.pullRequestsUpdateComment,
  WS_METHODS.pullRequestsSubmitReview,
  WS_METHODS.pullRequestsReplyToThread,
  WS_METHODS.pullRequestsSetThreadResolution,
  WS_METHODS.pullRequestsSetReaction,
  WS_METHODS.pullRequestsReviewerCandidates,
  WS_METHODS.pullRequestsRequestReviewers,
  WS_METHODS.pullRequestsLabelCandidates,
  WS_METHODS.pullRequestsSetLabels,
  WS_METHODS.pullRequestsArtifacts,
];

// Also called by the thread-row badge, thread details, composer and diff-comment mentions, link
// previews, prompt links or the client's pull request routing.
const PULL_REQUEST_KEPT_METHODS = [
  WS_METHODS.pullRequestsList,
  WS_METHODS.pullRequestsFilterOptions,
  WS_METHODS.pullRequestsSummary,
  WS_METHODS.pullRequestsRouting,
  WS_METHODS.pullRequestsRoutingIdentity,
  WS_METHODS.pullRequestsStack,
  WS_METHODS.pullRequestsLinkedThreads,
  WS_METHODS.pullRequestsDetail,
  WS_METHODS.pullRequestsPreview,
  WS_METHODS.pullRequestsChecks,
  WS_METHODS.pullRequestsActivity,
  WS_METHODS.pullRequestsChangeBreakdown,
  WS_METHODS.pullRequestsRunAction,
  WS_METHODS.pullRequestsInvalidate,
  WS_METHODS.pullRequestsReportState,
  WS_METHODS.pullRequestsSubscribeRefreshes,
  WS_METHODS.pullRequestsSubscribeLinkedThreadRefreshes,
];

describe("withForkFeatureSettings", () => {
  it("keeps a stored setting on only while its switch is on", () => {
    const stored = {
      guestSharingEnabled: true,
      enablePreviewTunnel: true,
      enableDeviceSupport: true,
      enableAgentDeviceAccess: true,
      workflowsEnabled: false,
      reviewGuidesEnabled: false,
      agentFeedback: { mode: "on-request" },
      other: "kept",
    };
    expect(withForkFeatureSettings(stored)).toEqual({
      guestSharingEnabled: forkPolicy.guestLinks,
      enablePreviewTunnel: forkPolicy.previewTunnel,
      enableDeviceSupport: forkPolicy.devices,
      enableAgentDeviceAccess: forkPolicy.devices,
      workflowsEnabled: false,
      reviewGuidesEnabled: false,
      agentFeedback: { mode: forkPolicy.productAnalytics ? "on-request" : "off" },
      other: "kept",
    });
  });

  it("returns settings that need no change as they are", () => {
    const off = {
      guestSharingEnabled: false,
      enablePreviewTunnel: false,
      enableDeviceSupport: false,
      enableAgentDeviceAccess: false,
      workflowsEnabled: false,
      reviewGuidesEnabled: false,
      agentFeedback: { mode: "off" },
    };
    expect(withForkFeatureSettings(off)).toBe(off);
  });
});

describe("withoutForkCloudConfig", () => {
  it("drops every Clerk and relay key only while cloud sign-in is off", () => {
    const env = {
      T3CODE_CLERK_PUBLISHABLE_KEY: "pk",
      VITE_CLERK_JWT_TEMPLATE: "template",
      EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY: "pk",
      T3CODE_RELAY_URL: "https://relay.example",
      VITE_T3CODE_RELAY_URL: "https://relay.example",
      T3CODE_RELAY_CLIENT_OTLP_TRACES_URL: "https://otlp.example",
      VITE_RELAY_OTLP_TRACES_TOKEN: "token",
      T3CODE_MOBILE_OTLP_TRACES_URL: "https://otlp.example",
      PATH: "/usr/bin",
    };
    expect(withoutForkCloudConfig(env)).toEqual(
      forkPolicy.cloudSignIn
        ? env
        : { T3CODE_MOBILE_OTLP_TRACES_URL: "https://otlp.example", PATH: "/usr/bin" },
    );
  });
});

describe("withUpstreamPolicy", () => {
  it("turns every switch on and keeps the module's other exports", () => {
    const upstream = withUpstreamPolicy({ forkPolicy, other: 1 });
    expect(Object.keys(upstream.forkPolicy)).toEqual(Object.keys(forkPolicy));
    expect(Object.values(upstream.forkPolicy).every((value) => value === true)).toBe(true);
    expect(upstream).toHaveProperty("other", 1);
    expect(upstream.forkProviderDrivers.includes("cursor")).toBe(true);
    expect(upstream.forkSourceControlHosts.includes("bitbucket")).toBe(true);
    expect(upstream.forkProviderDrivers.includes("made-up")).toBe(true);
    expect(upstream.forkSourceControlHosts.includes("made-up")).toBe(true);
  });
});

describe("forkFeatureOffMessage", () => {
  it("names the fork as the one that turned the feature off", () => {
    expect(forkFeatureOffMessage("voice and dictation")).toBe(
      "t13z Code has voice and dictation turned off.",
    );
  });
});

describe("fork product areas", () => {
  it("turns off stored workflows and review guides only while their switches are off", () => {
    const stored = {
      guestSharingEnabled: false,
      enablePreviewTunnel: false,
      enableDeviceSupport: false,
      enableAgentDeviceAccess: false,
      workflowsEnabled: true,
      reviewGuidesEnabled: true,
      agentFeedback: { mode: "off" },
    };
    expect(withForkFeatureSettings(stored)).toMatchObject({
      workflowsEnabled: forkPolicy.workflows,
      reviewGuidesEnabled: forkPolicy.pullRequestPages,
    });
    expect(stored.workflowsEnabled).toBe(true);
  });

  it("refuses each area's RPC methods, naming the app, only while its switch is off", () => {
    expect(forkRefusedRpcMethod(WS_METHODS.issuesList) !== undefined).toBe(!forkPolicy.issues);
    expect(forkRefusedRpcMethod(WS_METHODS.issuesSummaries) !== undefined).toBe(!forkPolicy.issues);
    expect(forkRefusedRpcMethod(WS_METHODS.serverPrepareTriage) !== undefined).toBe(
      !forkPolicy.issues,
    );
    expect(forkRefusedRpcMethod(WS_METHODS.workflowsSubscribe) !== undefined).toBe(
      !forkPolicy.workflows,
    );
    expect(forkRefusedRpcMethod(WS_METHODS.guestShareList) !== undefined).toBe(
      !forkPolicy.guestLinks,
    );
    expect(forkRefusedRpcMethod(WS_METHODS.serverGetWrappedHistory) !== undefined).toBe(
      !forkPolicy.wrapped,
    );
    expect(forkRefusedRpcMethod(WS_METHODS.pullRequestsGenerateReviewGuide) !== undefined).toBe(
      !forkPolicy.pullRequestPages,
    );
    for (const method of [
      WS_METHODS.threadHandoffOptions,
      WS_METHODS.threadHandoffStart,
      WS_METHODS.threadHandoffCancel,
      WS_METHODS.threadHandoffAdopt,
      WS_METHODS.captainsMoveLinkedThread,
    ])
      expect(forkRefusedRpcMethod(method) !== undefined, method).toBe(
        !forkPolicy.remoteEnvironments,
      );
    for (const method of [
      WS_METHODS.homeWidgetsSubscribe,
      WS_METHODS.homeWidgetsApplyEdits,
      WS_METHODS.homeWidgetsDelete,
    ])
      expect(forkRefusedRpcMethod(method) !== undefined, method).toBe(!forkPolicy.mobileApp);
    for (const method of [WS_METHODS.serverReportClientError, WS_METHODS.serverSetTelemetryTier])
      expect(forkRefusedRpcMethod(method) !== undefined, method).toBe(!forkPolicy.productAnalytics);
    if (!forkPolicy.issues)
      expect(forkRefusedRpcMethod(WS_METHODS.issuesList)).toContain("t13z Code");
  });

  it("names only real RPC methods, and none the pull request badge or scheduled tasks use", () => {
    const refused = Object.values(WS_METHODS).filter(
      (method) => forkRefusedRpcMethod(method) !== undefined,
    );
    const expected =
      (forkPolicy.issues ? 0 : 16) +
      (forkPolicy.pullRequestPages ? 0 : PULL_REQUEST_PAGE_METHODS.length) +
      (forkPolicy.remoteEnvironments ? 0 : 5) +
      (forkPolicy.mobileApp ? 0 : 3) +
      (forkPolicy.productAnalytics ? 0 : 2) +
      (forkPolicy.workflows ? 0 : 10) +
      (forkPolicy.guestLinks ? 0 : 1) +
      (forkPolicy.wrapped ? 0 : 1);
    expect(refused).toHaveLength(expected);
    expect(refused.filter((method) => method.startsWith("scheduledTasks."))).toEqual([]);
  });

  it("refuses the methods only the pull request page and panels call, and keeps the rest", () => {
    const pullRequestMethods = Object.values(WS_METHODS).filter((method) =>
      method.startsWith("pullRequests."),
    );
    expect([...PULL_REQUEST_PAGE_METHODS, ...PULL_REQUEST_KEPT_METHODS].toSorted()).toEqual(
      pullRequestMethods.toSorted(),
    );
    for (const method of PULL_REQUEST_PAGE_METHODS)
      expect(forkRefusedRpcMethod(method) !== undefined, method).toBe(!forkPolicy.pullRequestPages);
    for (const method of PULL_REQUEST_KEPT_METHODS)
      expect(forkRefusedRpcMethod(method), method).toBeUndefined();
  });
});

describe("forkKeepsProvider", () => {
  it("keeps Codex, Claude, Antigravity, OpenCode and Pi and hides the rest", () => {
    for (const driver of ["codex", "claudeAgent", "antigravity", "opencode", "pi"]) {
      expect(forkKeepsProvider(driver), driver).toBe(true);
    }
    for (const driver of ["cursor", "grok", "kiro", "muse", "fx", "acpRegistry"]) {
      expect(forkKeepsProvider(driver), driver).toBe(false);
    }
  });

  it("keeps the ACP registry in a dev build, which runs the Replay (dev) provider", () => {
    expect(forkKeepsProvider("acpRegistry", true)).toBe(true);
    expect(forkKeepsProvider("cursor", true)).toBe(false);
  });

  it("says the fork turned a hidden provider off", () => {
    expect(forkProviderOffReason("cursor", "Cursor")).toBe(
      "t13z Code has the Cursor provider turned off.",
    );
    expect(forkProviderOffReason("codex", "Codex")).toBeUndefined();
  });
});

describe("forkKeepsSourceControlHost", () => {
  it("keeps GitHub and GitLab and hides every other host", () => {
    expect(forkKeepsSourceControlHost("github")).toBe(true);
    expect(forkKeepsSourceControlHost("gitlab")).toBe(true);
    for (const kind of [
      "bitbucket",
      "azure-devops",
      "forgejo",
      "gitcafe",
      "cursor-origin",
      "tanstack-source",
    ]) {
      expect(forkKeepsSourceControlHost(kind), kind).toBe(false);
    }
  });
});
