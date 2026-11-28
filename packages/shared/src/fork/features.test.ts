import { describe, expect, it } from "vite-plus/test";

import {
  forkFeatureOffMessage,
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
      enableDeviceSupport: true,
      enableAgentDeviceAccess: true,
      simlockDeviceHostsEnabled: true,
      other: "kept",
    };
    expect(withForkFeatureSettings(stored)).toEqual({
      guestSharingEnabled: forkPolicy.guestLinks,
      linkedEnvironmentsEnabled: forkPolicy.remoteEnvironments,
      enablePreviewTunnel: forkPolicy.previewTunnel,
      enableDeviceSupport: forkPolicy.devices,
      enableAgentDeviceAccess: forkPolicy.devices,
      simlockDeviceHostsEnabled: forkPolicy.devices,
      other: "kept",
    });
  });

  it("returns settings that need no change as they are", () => {
    const off = {
      guestSharingEnabled: false,
      linkedEnvironmentsEnabled: false,
      enablePreviewTunnel: false,
      enableDeviceSupport: false,
      enableAgentDeviceAccess: false,
      simlockDeviceHostsEnabled: false,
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

describe("forkFeatureOffMessage", () => {
  it("names the fork as the one that turned the feature off", () => {
    expect(forkFeatureOffMessage("voice and dictation")).toBe(
      "T13Z Code has voice and dictation turned off.",
    );
  });
});
