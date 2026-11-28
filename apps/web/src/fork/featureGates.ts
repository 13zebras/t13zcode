import { forkPolicy } from "@t3tools/shared/fork/policy";

/**
 * Where the web app hides the features `forkPolicy` turns off. Each list maps a switch to the
 * entry points upstream reaches that feature from; the server refuses the feature on its own.
 */

/** Settings search ids, which are also the ids of their rows. */
const HIDDEN_SETTINGS: ReadonlyArray<readonly [boolean, ReadonlyArray<string>]> = [
  [
    forkPolicy.cloudSignIn,
    [
      "t3-connect",
      "connect-device-approval",
      "hold-webhooks-while-offline",
      "publish-agent-activity",
    ],
  ],
  [forkPolicy.mobileApp, ["mobile-app"]],
  [forkPolicy.tailscaleServe, ["tailscale-https"]],
  [forkPolicy.guestLinks, ["guest-links"]],
  [forkPolicy.remoteEnvironments, ["linked-environments-beta", "linked-environments"]],
  [forkPolicy.previewTunnel, ["preview-tunnel"]],
  [forkPolicy.networkAccess, ["network-access"]],
  [forkPolicy.updateTrackSwitch, ["update-track"]],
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
  [forkPolicy.workflows, ["workflows-beta", "workflow-skipped-runs"]],
];

/** Command palette item values. */
const HIDDEN_PALETTE_ITEMS: ReadonlyArray<readonly [boolean, ReadonlyArray<string>]> = [
  [forkPolicy.guestLinks, ["action:share-thread-with-guest"]],
  [forkPolicy.mcpForOtherApps, ["action:use-in-another-app"]],
  [forkPolicy.issues, ["action:issues", "action:triage"]],
  [forkPolicy.pullRequestPages, ["action:pull-requests", "action:open-thread-pull-requests"]],
  [forkPolicy.workflows, ["action:workflows"]],
];

/** App routes and everything under them; a direct visit goes home, and settings nav hides them. */
const HIDDEN_ROUTES: ReadonlyArray<readonly [boolean, ReadonlyArray<string>]> = [
  [forkPolicy.cloudSignIn, ["/connect", "/approve-agent"]],
  [forkPolicy.guestLinks, ["/guest"]],
  [forkPolicy.remoteEnvironments, ["/linked"]],
  [forkPolicy.mcpForOtherApps, ["/connect-agent"]],
  [forkPolicy.issues, ["/issues"]],
  [forkPolicy.pullRequestPages, ["/pull-requests"]],
  [forkPolicy.workflows, ["/workflows"]],
];

const hiddenSet = (lists: ReadonlyArray<readonly [boolean, ReadonlyArray<string>]>) =>
  new Set(lists.flatMap(([enabled, values]) => (enabled ? [] : values)));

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

/** Whether a whole Settings section with this id shows, for sections rendered without a row. */
export const forkShowsSettingsSection = (id: string) => !hiddenSettings.has(id);

/** Right panel tab kinds of features a switch turns off; the store opens none of them. */
const HIDDEN_PANEL_KINDS: ReadonlyArray<readonly [boolean, ReadonlyArray<string>]> = [
  [forkPolicy.issues, ["issue"]],
  [forkPolicy.pullRequestPages, ["pull-request", "pull-requests"]],
];

const hiddenPanelKinds = hiddenSet(HIDDEN_PANEL_KINDS);

export const forkShowsPanelSurface = (surface: { readonly kind: string }) =>
  !hiddenPanelKinds.has(surface.kind);
