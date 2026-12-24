import type { ClientSettings } from "@t3tools/contracts/settings";
import { mSource, msg } from "gt-react";

import type { SettingsSearchItem } from "~/components/settings/settingsSearch";
import type { MessageResolver } from "~/i18n/messages";

/** Settings search entries for the region rows, spread into `SETTINGS_SEARCH_ITEMS`. */
export const REGION_FONT_SEARCH_ITEMS = [
  {
    id: "sidebar-projects-font",
    title: msg("Sidebar projects font"),
    to: "/settings/appearance",
    searchTerms: [msg("typography family size sidebar project folder names")],
  },
  {
    id: "sidebar-threads-font",
    title: msg("Sidebar threads font"),
    to: "/settings/appearance",
    searchTerms: [msg("typography size sidebar thread titles rows")],
  },
  {
    id: "conversation-font",
    title: msg("Conversation font"),
    to: "/settings/appearance",
    searchTerms: [msg("typography family size chat messages replies markdown")],
  },
  {
    id: "work-log-font",
    title: msg("Work log font"),
    to: "/settings/appearance",
    searchTerms: [msg("typography family size tool calls commands activity")],
  },
  {
    id: "chrome-font",
    title: msg("Menus and chrome font"),
    to: "/settings/appearance",
    searchTerms: [msg("typography family size menus command palette top bar header")],
  },
] as const satisfies ReadonlyArray<SettingsSearchItem>;

export const REGION_FONT_SEARCH_IDS = REGION_FONT_SEARCH_ITEMS.map((item) => item.id);

/** Every region back to "Follow Interface". */
export const RESET_REGION_FONTS = {
  fontSizeSidebarProjects: null,
  fontSizeSidebarThreads: null,
  fontSizeConversation: null,
  fontSizeWorkLog: null,
  fontSizeChrome: null,
  fontFamilySidebar: null,
  fontFamilyConversation: null,
  fontFamilyWorkLog: null,
  fontFamilyChrome: null,
} satisfies Partial<ClientSettings>;

type RegionFontSettings = Pick<ClientSettings, keyof typeof RESET_REGION_FONTS>;

/** Rows that no longer follow the Interface font. The shared sidebar typeface belongs to the projects row. */
export function getChangedRegionFontLabels(
  settings: RegionFontSettings,
  resolve: MessageResolver = mSource,
): string[] {
  return [
    ...(settings.fontSizeSidebarProjects !== null || settings.fontFamilySidebar !== null
      ? [resolve(msg("Sidebar projects font"))]
      : []),
    ...(settings.fontSizeSidebarThreads !== null ? [resolve(msg("Sidebar threads font"))] : []),
    ...(settings.fontSizeConversation !== null || settings.fontFamilyConversation !== null
      ? [resolve(msg("Conversation font"))]
      : []),
    ...(settings.fontSizeWorkLog !== null || settings.fontFamilyWorkLog !== null
      ? [resolve(msg("Work log font"))]
      : []),
    ...(settings.fontSizeChrome !== null || settings.fontFamilyChrome !== null
      ? [resolve(msg("Menus and chrome font"))]
      : []),
  ];
}
