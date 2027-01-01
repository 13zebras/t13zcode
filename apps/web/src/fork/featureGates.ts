import { forkPolicy } from "@t3tools/shared/fork/policy";

import type { SettingsSearchItemId } from "../components/settings/settingsSearch";

/**
 * Where the web app hides the features `forkPolicy` turns off. Each list maps a switch to the
 * entry points upstream reaches that feature from; the server refuses the feature on its own.
 */

/** Settings search ids, which are also the ids of their rows. */
export const HIDDEN_SETTINGS: ReadonlyArray<
  readonly [boolean, ReadonlyArray<SettingsSearchItemId>]
> = [
  [
    forkPolicy.cloudSignIn,
    [
      "t3-connect",
      "connect-device-approval",
      "hold-webhooks-while-offline",
      "publish-agent-activity",
      "phone-alert-hold",
      "host-request-notifications",
    ],
  ],
  [forkPolicy.mobileApp, ["mobile-app"]],
  [forkPolicy.productAnalytics, ["agent-feedback", "telemetry"]],
  [forkPolicy.tailscaleServe, ["tailscale-https"]],
  [forkPolicy.guestLinks, ["guest-links", "shared-threads"]],
  [forkPolicy.remoteEnvironments, ["linked-environments"]],
  [forkPolicy.previewTunnel, ["preview-tunnel"]],
  [forkPolicy.networkAccess, ["network-access"]],
  [forkPolicy.mcpForOtherApps, ["mcp-url"]],
  [forkPolicy.updateTrackSwitch, ["update-track"]],
  [forkPolicy.voice, ["keybinding-composer.dictation", "speech-translate-to-english"]],
  [forkPolicy.issues, ["issue-trackers"]],
  [
    forkPolicy.pullRequestPages,
    [
      "review-guides",
      "review-guide-model",
      "review-guide-instructions",
      "pull-request-links-open-in-app",
    ],
  ],
  [forkPolicy.workflows, ["workflows-beta"]],
  [forkPolicy.threadRowDetails, ["thread-row-details"]],
];

/** Command palette item values. */
export const HIDDEN_PALETTE_ITEMS: ReadonlyArray<readonly [boolean, ReadonlyArray<string>]> = [
  [forkPolicy.guestLinks, ["action:share-thread-with-guest"]],
  [forkPolicy.mcpForOtherApps, ["action:use-in-another-app"]],
  [forkPolicy.issues, ["action:issues", "action:triage"]],
  [forkPolicy.pullRequestPages, ["action:pull-requests", "action:open-thread-pull-requests"]],
  [forkPolicy.workflows, ["action:workflows"]],
  [forkPolicy.wrapped, ["action:wrapped"]],
  [forkPolicy.customFrontend, ["action:custom-frontend"]],
];

/** App routes and everything under them; a direct visit goes home, and settings nav hides them. */
export const HIDDEN_ROUTES: ReadonlyArray<readonly [boolean, ReadonlyArray<string>]> = [
  [forkPolicy.cloudSignIn, ["/connect", "/approve-agent"]],
  [forkPolicy.guestLinks, ["/guest"]],
  [forkPolicy.remoteEnvironments, ["/linked"]],
  [forkPolicy.mcpForOtherApps, ["/connect-agent"]],
  [forkPolicy.voice, ["/settings/voice"]],
  [forkPolicy.snapShot, ["/settings/snap-shot"]],
  [forkPolicy.devices, ["/settings/devices"]],
  [forkPolicy.issues, ["/issues"]],
  [forkPolicy.pullRequestPages, ["/pull-requests"]],
  [forkPolicy.workflows, ["/workflows"]],
  [forkPolicy.wrapped, ["/wrapped"]],
];

const hiddenSet = (lists: ReadonlyArray<readonly [boolean, ReadonlyArray<string>]>) =>
  new Set<string>(lists.flatMap(([enabled, values]) => (enabled ? [] : values)));

const hiddenSettings = hiddenSet(HIDDEN_SETTINGS);
const hiddenPaletteItems = hiddenSet(HIDDEN_PALETTE_ITEMS);
const hiddenRoutes = [...hiddenSet(HIDDEN_ROUTES)];

/** Whether a settings row or search result with this id shows. Rows without an id always do. */
export const forkShowsSetting = (id: string | undefined) =>
  id === undefined || !hiddenSettings.has(id);

export const forkShowsPaletteItem = (item: { readonly value: string }) =>
  !hiddenPaletteItems.has(item.value);

export const forkAllowsRoute = (pathname: string) =>
  !hiddenRoutes.some((route) => pathname === route || pathname.startsWith(`${route}/`));

/** Settings sidebar groups without the pages a switch hides. */
export function forkSettingsNavGroups<Group extends { readonly paths: ReadonlyArray<string> }>(
  groups: ReadonlyArray<Group>,
): ReadonlyArray<Group> {
  if (hiddenRoutes.length === 0) return groups;
  return groups
    .map((group) => ({ ...group, paths: group.paths.filter(forkAllowsRoute) }))
    .filter((group) => group.paths.length > 0);
}

/** Keybinding commands, hidden from the Keybindings page and settings search. */
const HIDDEN_KEYBINDING_COMMANDS: ReadonlyArray<readonly [boolean, ReadonlyArray<string>]> = [
  [forkPolicy.voice, ["composer.dictation"]],
];

const hiddenKeybindingCommands = hiddenSet(HIDDEN_KEYBINDING_COMMANDS);

export const forkAllowsKeybindingCommand = (command: string) =>
  !hiddenKeybindingCommands.has(command);

/** Sidebar navigation entries (`OPTIONAL_NAVIGATION_ENTRIES`) of features a switch turns off. */
const HIDDEN_NAVIGATION_ENTRIES: ReadonlyArray<readonly [boolean, ReadonlyArray<string>]> = [
  [forkPolicy.pullRequestPages, ["pullRequests"]],
  [forkPolicy.issues, ["issues"]],
];

const hiddenNavigationEntries = hiddenSet(HIDDEN_NAVIGATION_ENTRIES);

/** The navigation entries Settings offers a toggle for, without those of hidden features. */
export const forkNavigationEntries = <Entry extends string>(entries: ReadonlyArray<Entry>) =>
  entries.filter((entry) => !hiddenNavigationEntries.has(entry));

/** Right panel surface kinds the add menu offers and the panel renders. */
const HIDDEN_RIGHT_PANEL_KINDS: ReadonlyArray<readonly [boolean, ReadonlyArray<string>]> = [
  [forkPolicy.devices, ["device"]],
];

const hiddenRightPanelKinds = hiddenSet(HIDDEN_RIGHT_PANEL_KINDS);

export const forkShowsRightPanelKind = (kind: string) => !hiddenRightPanelKinds.has(kind);
/** Whether a whole Settings section with this id shows, for sections rendered without a row. */
export const forkShowsSettingsSection = (id: string) => !hiddenSettings.has(id);

/** Right panel tab kinds of features a switch turns off; the store opens none of them. */
const HIDDEN_PANEL_KINDS: ReadonlyArray<readonly [boolean, ReadonlyArray<string>]> = [
  [forkPolicy.issues, ["issue"]],
  [forkPolicy.pullRequestPages, ["pull-request", "pull-requests"]],
];

const hiddenPanelKinds = hiddenSet(HIDDEN_PANEL_KINDS);

/** Whether Read aloud is on: the voice switch, then the user's own choice (a copied profile may have it on). */
export const forkReadsAloud = (provider: string) => forkPolicy.voice && provider !== "off";

export const forkShowsPanelSurface = (surface: { readonly kind: string }) =>
  !hiddenPanelKinds.has(surface.kind);
