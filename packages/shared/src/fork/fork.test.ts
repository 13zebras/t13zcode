import { describe, expect, it, vi } from "vite-plus/test";

import { forkIdentity } from "@t3tools/shared/fork/identity";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import { faviconUrlForOrigin, toolActivityFaviconUrl } from "@t3tools/shared/favicon";
import { isRelayTracingEnabled } from "@t3tools/shared/otelEnvironment";

vi.mock("@t3tools/shared/fork/policy", async (load) =>
  (await import("@t3tools/shared/fork/testing")).withSwitchesOff(
    await load(),
    "relayTracing",
    "externalIcons",
  ),
);

describe("fork scaffolds", () => {
  it("resolve through the package's subpath exports", () => {
    expect(forkIdentity.appName).toBe("t13z Code");
    expect(forkIdentity.linkScheme).not.toContain(":");
    expect(forkPolicy.importLegacyProfiles).toBeTypeOf("boolean");
  });

  it("keep every identity value apart from upstream's", () => {
    const upstream = ["com.t3tools.t3code", ".t3", "t3code-v2", "t3code-dev", "t3code", "T3Code"];
    for (const value of Object.values(forkIdentity)) {
      expect(upstream).not.toContain(value);
    }
    expect(forkIdentity.devLinkScheme).not.toBe(forkIdentity.linkScheme);
    expect(forkIdentity.devUserDataDirName).not.toBe(forkIdentity.userDataDirName);
  });
});

describe("privacy", () => {
  it("keeps relay tracing off even when the environment asks for it", () => {
    expect(
      isRelayTracingEnabled({
        T3CODE_TELEMETRY_ENABLED: "true",
        T3CODE_OTEL_SDK_DISABLED: "false",
      }),
    ).toBe(false);
  });

  it("never builds a Google favicon address for a link or browser tab", () => {
    for (const url of ["https://example.com/page", "https://github.com/pingdotgg/t3code"]) {
      expect(faviconUrlForOrigin(url, 32)).toBeNull();
    }
  });

  it("gives a tool row no site icon it would have to fetch, only an inline one", () => {
    const inline = "data:image/png;base64,iVBORw0KGgo=";
    for (const appearance of ["light", "dark"] as const) {
      expect(
        toolActivityFaviconUrl({ pageUrl: "https://example.com/docs" }, appearance),
      ).toBeNull();
      expect(toolActivityFaviconUrl({ pageUrl: "https://github.com/x" }, appearance)).toBeNull();
      expect(
        toolActivityFaviconUrl(
          {
            pageUrl: "https://example.com/docs",
            faviconUrl: "https://example.com/icon.png",
            faviconUrlDark: "https://example.com/icon-dark.png",
          },
          appearance,
        ),
      ).toBeNull();
      expect(
        toolActivityFaviconUrl(
          { pageUrl: "https://example.com/docs", faviconUrl: inline },
          appearance,
        ),
      ).toBe(inline);
    }
  });
});
