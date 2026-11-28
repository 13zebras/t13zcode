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
    ],
  ],
  [forkPolicy.mobileApp, ["mobile-app"]],
  [forkPolicy.tailscaleServe, ["tailscale-https"]],
  [forkPolicy.guestLinks, ["guest-links"]],
  [forkPolicy.remoteEnvironments, ["linked-environments-beta", "linked-environments"]],
  [forkPolicy.previewTunnel, ["preview-tunnel"]],
  [forkPolicy.networkAccess, ["network-access"]],
  [forkPolicy.updateTrackSwitch, ["update-track"]],
];

/** Command palette item values. */
export const HIDDEN_PALETTE_ITEMS: ReadonlyArray<readonly [boolean, ReadonlyArray<string>]> = [
  [forkPolicy.guestLinks, ["action:share-thread-with-guest"]],
  [forkPolicy.mcpForOtherApps, ["action:use-in-another-app"]],
];

/** App routes and everything under them; a direct visit goes home, and settings nav hides them. */
export const HIDDEN_ROUTES: ReadonlyArray<readonly [boolean, ReadonlyArray<string>]> = [
  [forkPolicy.cloudSignIn, ["/connect", "/approve-agent"]],
  [forkPolicy.guestLinks, ["/guest"]],
  [forkPolicy.remoteEnvironments, ["/linked"]],
  [forkPolicy.mcpForOtherApps, ["/connect-agent"]],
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
