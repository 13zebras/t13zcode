import { describe, expect, it } from "vite-plus/test";

import { WS_METHODS } from "@t3tools/contracts";
import {
  forkRefusedRpcMethod,
  withForkFeatureSettings,
  withoutForkCloudConfig,
} from "@t3tools/shared/fork/features";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import { withUpstreamPolicy } from "@t3tools/shared/fork/testing";

describe("withForkFeatureSettings", () => {
  it("keeps a stored setting on only while its switch is on", () => {
    const stored = {
      guestSharingEnabled: true,
      linkedEnvironmentsEnabled: true,
      enablePreviewTunnel: true,
      workflowsEnabled: false,
      reviewGuidesEnabled: false,
      other: "kept",
    };
    expect(withForkFeatureSettings(stored)).toEqual({
      guestSharingEnabled: forkPolicy.guestLinks,
      linkedEnvironmentsEnabled: forkPolicy.remoteEnvironments,
      enablePreviewTunnel: forkPolicy.previewTunnel,
      workflowsEnabled: false,
      reviewGuidesEnabled: false,
      other: "kept",
    });
  });

  it("returns settings that need no change as they are", () => {
    const off = {
      guestSharingEnabled: false,
      linkedEnvironmentsEnabled: false,
      enablePreviewTunnel: false,
      workflowsEnabled: false,
      reviewGuidesEnabled: false,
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
  });
});

describe("fork product areas", () => {
  it("turns off stored workflows and review guides only while their switches are off", () => {
    const stored = {
      guestSharingEnabled: false,
      linkedEnvironmentsEnabled: false,
      enablePreviewTunnel: false,
      workflowsEnabled: true,
      reviewGuidesEnabled: true,
    };
    expect(withForkFeatureSettings(stored)).toMatchObject({
      workflowsEnabled: forkPolicy.workflows,
      reviewGuidesEnabled: forkPolicy.pullRequestPages,
    });
    expect(stored.workflowsEnabled).toBe(true);
  });

  it("refuses each area's RPC methods, naming the app, only while its switch is off", () => {
    expect(forkRefusedRpcMethod(WS_METHODS.issuesList) !== undefined).toBe(!forkPolicy.issues);
    expect(forkRefusedRpcMethod(WS_METHODS.serverPrepareTriage) !== undefined).toBe(
      !forkPolicy.issues,
    );
    expect(forkRefusedRpcMethod(WS_METHODS.workflowsSubscribe) !== undefined).toBe(
      !forkPolicy.workflows,
    );
    expect(forkRefusedRpcMethod(WS_METHODS.pullRequestsGenerateReviewGuide) !== undefined).toBe(
      !forkPolicy.pullRequestPages,
    );
    if (!forkPolicy.issues)
      expect(forkRefusedRpcMethod(WS_METHODS.issuesList)).toContain("T13Z Code");
  });

  it("names only real RPC methods, and none the pull request badge or scheduled tasks use", () => {
    const refused = Object.values(WS_METHODS).filter(
      (method) => forkRefusedRpcMethod(method) !== undefined,
    );
    const expected =
      (forkPolicy.issues ? 0 : 15) +
      (forkPolicy.pullRequestPages ? 0 : 3) +
      (forkPolicy.workflows ? 0 : 10);
    expect(refused).toHaveLength(expected);
    expect(
      refused.filter(
        (method) =>
          method.startsWith("scheduledTasks.") ||
          [
            WS_METHODS.pullRequestsSummary,
            WS_METHODS.pullRequestsChecks,
            WS_METHODS.pullRequestsList,
            WS_METHODS.pullRequestsDetail,
            WS_METHODS.pullRequestsSubscribeRefreshes,
            WS_METHODS.pullRequestsFilterOptions,
          ].includes(method as never),
      ),
    ).toEqual([]);
  });
});
