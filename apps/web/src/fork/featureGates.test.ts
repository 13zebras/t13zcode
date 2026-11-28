import { forkPolicy } from "@t3tools/shared/fork/policy";
import { describe, expect, it } from "vite-plus/test";

import {
  forkAllowsKeybindingCommand,
  forkAllowsRoute,
  forkSettingsNavGroups,
  forkShowsPaletteItem,
  forkShowsRightPanelKind,
  forkShowsSetting,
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

  it("hides voice, Snap Shot and devices while their switches are off", () => {
    expect(forkAllowsRoute("/settings/voice")).toBe(forkPolicy.voice);
    expect(forkAllowsRoute("/settings/snap-shot")).toBe(forkPolicy.snapShot);
    expect(forkAllowsRoute("/settings/devices")).toBe(forkPolicy.devices);
    expect(forkShowsSetting("simlock-hosts")).toBe(forkPolicy.devices);
    expect(forkShowsSetting("keybinding-composer.dictation")).toBe(forkPolicy.voice);
    expect(forkAllowsKeybindingCommand("composer.dictation")).toBe(forkPolicy.voice);
    expect(forkShowsRightPanelKind("device")).toBe(forkPolicy.devices);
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
