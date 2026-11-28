import { forkPolicy } from "@t3tools/shared/fork/policy";
import { describe, expect, it } from "vite-plus/test";

import {
  forkAllowsRoute,
  forkSettingsNavGroups,
  forkShowsPaletteItem,
  forkShowsPanelSurface,
  forkShowsSetting,
  forkShowsSettingsSection,
} from "./featureGates";

describe("fork feature gates", () => {
  it("shows a feature's settings only while its switch is on", () => {
    expect(forkShowsSetting("guest-links")).toBe(forkPolicy.guestLinks);
    expect(forkShowsSetting("network-access")).toBe(forkPolicy.networkAccess);
    expect(forkShowsSetting("update-track")).toBe(forkPolicy.updateTrackSwitch);
    expect(forkShowsSetting("mobile-app")).toBe(forkPolicy.mobileApp);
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
    expect(forkAllowsRoute("/settings/scheduled-tasks")).toBe(true);
  });

  it("opens no issue or pull request panel tab while they are off", () => {
    expect(forkShowsPanelSurface({ kind: "issue" })).toBe(forkPolicy.issues);
    expect(forkShowsPanelSurface({ kind: "pull-request" })).toBe(forkPolicy.pullRequestPages);
    expect(forkShowsPanelSurface({ kind: "pull-requests" })).toBe(forkPolicy.pullRequestPages);
    expect(forkShowsPanelSurface({ kind: "diff" })).toBe(true);
  });
});
