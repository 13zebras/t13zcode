import { forkPolicy } from "@t3tools/shared/fork/policy";
import { describe, expect, it } from "vite-plus/test";

import commandPaletteSource from "../components/CommandPalette.tsx?raw";
import readAloudButtonSource from "../components/chat/ReadAloudButton.tsx?raw";
import messagesTimelineSource from "../components/chat/MessagesTimeline.tsx?raw";
import usageLimitsSource from "./usage/UsageLimitsPooled.tsx?raw";
import usageRouteSource from "../routes/_chat.usage.tsx?raw";
import { SETTINGS_SEARCH_ITEMS } from "../components/settings/settingsSearch";
import routeTreeSource from "../routeTree.gen.ts?raw";
import {
  HIDDEN_PALETTE_ITEMS,
  HIDDEN_ROUTES,
  HIDDEN_SETTINGS,
  forkAllowsKeybindingCommand,
  forkAllowsRoute,
  forkNavigationEntries,
  forkReadsAloud,
  forkSettingsNavGroups,
  forkShowsPaletteItem,
  forkShowsRightPanelKind,
  forkShowsPanelSurface,
  forkShowsSetting,
  forkShowsSettingsSection,
} from "./featureGates";

describe("fork feature gates", () => {
  it("shows a feature's settings only while its switch is on", () => {
    expect(forkShowsSetting("guest-links")).toBe(forkPolicy.guestLinks);
    expect(forkShowsSettingsSection("shared-threads")).toBe(forkPolicy.guestLinks);
    expect(forkShowsSetting("network-access")).toBe(forkPolicy.networkAccess);
    expect(forkShowsSetting("update-track")).toBe(forkPolicy.updateTrackSwitch);
    expect(forkShowsSetting("mobile-app")).toBe(forkPolicy.mobileApp);
    expect(forkShowsSetting("mcp-url")).toBe(forkPolicy.mcpForOtherApps);
    expect(forkShowsSetting("agent-feedback")).toBe(forkPolicy.productAnalytics);
    expect(forkShowsSetting("telemetry")).toBe(forkPolicy.productAnalytics);
    expect(forkShowsSetting("host-request-notifications")).toBe(forkPolicy.cloudSignIn);
    expect(forkShowsSetting("theme")).toBe(true);
    expect(forkShowsSetting(undefined)).toBe(true);
  });

  it("shows a feature's palette actions only while its switch is on", () => {
    expect(forkShowsPaletteItem({ value: "action:use-in-another-app" })).toBe(
      forkPolicy.mcpForOtherApps,
    );
    expect(forkShowsPaletteItem({ value: "action:share-thread-with-guest" })).toBe(
      forkPolicy.guestLinks,
    );
    expect(forkShowsPaletteItem({ value: "action:new-thread" })).toBe(true);
  });

  it("matches a hidden route and the paths under it, not a longer name", () => {
    expect(forkAllowsRoute("/guest")).toBe(forkPolicy.guestLinks);
    expect(forkAllowsRoute("/linked/a/b/c")).toBe(forkPolicy.remoteEnvironments);
    expect(forkAllowsRoute("/connect")).toBe(forkPolicy.cloudSignIn);
    expect(forkAllowsRoute("/connect-agent")).toBe(forkPolicy.mcpForOtherApps);
    expect(forkAllowsRoute("/pair")).toBe(true);
    expect(forkAllowsRoute("/settings/access")).toBe(true);
    expect(forkAllowsRoute("/")).toBe(true);
  });

  it("keeps settings sidebar groups that hide nothing", () => {
    const groups = [{ paths: ["/settings/general", "/settings/access"] }];
    expect(forkSettingsNavGroups(groups)).toEqual(groups);
  });

  // An upstream rename would otherwise leave a feature showing with nothing failing.
  it("names only settings, palette items and routes that exist", () => {
    const settingIds = new Set<string>(SETTINGS_SEARCH_ITEMS.map((item) => item.id));
    for (const [, ids] of HIDDEN_SETTINGS) {
      for (const id of ids) expect(settingIds.has(id), id).toBe(true);
    }
    for (const [, values] of HIDDEN_PALETTE_ITEMS) {
      for (const value of values) expect(commandPaletteSource).toContain(`value: "${value}"`);
    }
    for (const [, routes] of HIDDEN_ROUTES) {
      for (const route of routes)
        expect(routeTreeSource).toMatch(new RegExp(`fullPath: '${route}[/']`));
    }
  });

  it("hides voice, Snap Shot and devices while their switches are off", () => {
    expect(forkAllowsRoute("/settings/voice")).toBe(forkPolicy.voice);
    expect(forkAllowsRoute("/settings/snap-shot")).toBe(forkPolicy.snapShot);
    expect(forkAllowsRoute("/settings/devices")).toBe(forkPolicy.devices);
    expect(forkShowsSetting("keybinding-composer.dictation")).toBe(forkPolicy.voice);
    expect(forkShowsSetting("speech-translate-to-english")).toBe(forkPolicy.voice);
    expect(forkAllowsKeybindingCommand("composer.dictation")).toBe(forkPolicy.voice);
    expect(forkShowsRightPanelKind("device")).toBe(forkPolicy.devices);
  });

  // A profile copied from T3 Code can have Read aloud on, so the user's choice alone is not enough.
  it("reads aloud only with the voice switch on and a provider chosen", () => {
    expect(forkReadsAloud("system")).toBe(forkPolicy.voice);
    expect(forkReadsAloud("off")).toBe(false);
    // Both entry points, the reply's button and "Read from here", go through the gate.
    expect(readAloudButtonSource).toContain("forkReadsAloud(settings.provider)");
    expect(messagesTimelineSource).toContain("forkReadsAloud(readAloudSettings.provider)");
    // The offsets the rows speak from follow the same gate.
    expect(messagesTimelineSource).toContain(
      "readAloudEnabled: forkReadsAloud(readAloudSettings.provider)",
    );
  });

  it("keeps the browser preview, which shares the right panel with devices", () => {
    expect(forkShowsRightPanelKind("preview")).toBe(true);
    expect(forkAllowsRoute("/settings/browser")).toBe(true);
    expect(forkShowsSetting("agent-browser-access")).toBe(true);
    expect(forkAllowsKeybindingCommand("preview.toggle")).toBe(true);
    expect(forkSettingsNavGroups([{ paths: ["/settings/browser", "/settings/devices"] }])).toEqual([
      {
        paths: forkPolicy.devices
          ? ["/settings/browser", "/settings/devices"]
          : ["/settings/browser"],
      },
    ]);
  });
});

describe("fork product area gates", () => {
  it("hides the settings of issues, pull request pages and workflows while they are off", () => {
    expect(forkShowsSetting("workflows-beta")).toBe(forkPolicy.workflows);
    expect(forkShowsSetting("workflow-skipped-runs")).toBe(forkPolicy.workflows);
    expect(forkShowsSetting("review-guides")).toBe(forkPolicy.pullRequestPages);
    expect(forkShowsSetting("pull-request-links-open-in-app")).toBe(forkPolicy.pullRequestPages);
    expect(forkShowsSettingsSection("issue-trackers")).toBe(forkPolicy.issues);
    expect(forkShowsSetting("scheduled-tasks")).toBe(true);
    expect(forkShowsSetting("auto-settle-merged-threads")).toBe(true);
  });

  it("hides their palette actions and keeps linking a pull request", () => {
    expect(forkShowsPaletteItem({ value: "action:issues" })).toBe(forkPolicy.issues);
    expect(forkShowsPaletteItem({ value: "action:triage" })).toBe(forkPolicy.issues);
    expect(forkShowsPaletteItem({ value: "action:workflows" })).toBe(forkPolicy.workflows);
    expect(forkShowsPaletteItem({ value: "action:wrapped" })).toBe(forkPolicy.wrapped);
    expect(forkShowsPaletteItem({ value: "action:custom-frontend" })).toBe(
      forkPolicy.customFrontend,
    );
    expect(forkShowsPaletteItem({ value: "action:pull-requests" })).toBe(
      forkPolicy.pullRequestPages,
    );
    expect(forkShowsPaletteItem({ value: "action:open-thread-pull-requests" })).toBe(
      forkPolicy.pullRequestPages,
    );
    expect(forkShowsPaletteItem({ value: "action:link-pull-request" })).toBe(true);
  });

  it("sends a direct visit to their pages home and keeps scheduled tasks", () => {
    expect(forkAllowsRoute("/issues")).toBe(forkPolicy.issues);
    expect(forkAllowsRoute("/pull-requests")).toBe(forkPolicy.pullRequestPages);
    expect(forkAllowsRoute("/workflows")).toBe(forkPolicy.workflows);
    expect(forkAllowsRoute("/wrapped")).toBe(forkPolicy.wrapped);
    expect(forkAllowsRoute("/settings/scheduled-tasks")).toBe(true);
  });

  it("opens no issue or pull request panel tab while they are off", () => {
    expect(forkShowsPanelSurface({ kind: "issue" })).toBe(forkPolicy.issues);
    expect(forkShowsPanelSurface({ kind: "pull-request" })).toBe(forkPolicy.pullRequestPages);
    expect(forkShowsPanelSurface({ kind: "pull-requests" })).toBe(forkPolicy.pullRequestPages);
    expect(forkShowsPanelSurface({ kind: "diff" })).toBe(true);
  });

  it("picks the Usage page and its limits layout by their switches", () => {
    expect(usageRouteSource).toContain("forkPolicy.usageLimitPools ? UsagePage : ForkUsagePage");
    expect(usageLimitsSource).toContain("forkPolicy.usageLimitLedger ?");
    expect(usageLimitsSource).toContain("<UsageLimitLedger");
    expect(usageLimitsSource).toContain("UsageLimitColumns");
    expect(usageLimitsSource).toContain("<ForkUsageLimitCards");
  });

  it("offers a navigation toggle only for the entries of features that are on", () => {
    const entries = forkNavigationEntries(["pullRequests", "issues", "usage"]);
    expect(entries.includes("pullRequests")).toBe(forkPolicy.pullRequestPages);
    expect(entries.includes("issues")).toBe(forkPolicy.issues);
    expect(entries.includes("usage")).toBe(true);
  });

  it("keeps the navigation entries row findable by what it still offers", () => {
    const item = SETTINGS_SEARCH_ITEMS.find((entry) => entry.id === "navigation-entries");
    expect(item).toBeDefined();
    expect(JSON.stringify(item)).toMatch(/usage/);
    expect(forkShowsSetting("navigation-entries")).toBe(true);
    if (!forkPolicy.pullRequestPages) expect(JSON.stringify(item)).not.toMatch(/pull requests/);
    if (!forkPolicy.issues) expect(JSON.stringify(item)).not.toMatch(/issues/);
  });
});
