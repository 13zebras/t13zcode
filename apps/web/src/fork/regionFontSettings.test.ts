import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { describe, expect, it } from "vite-plus/test";

import {
  isAdvancedTypographyTarget,
  searchSettings,
  SETTINGS_SEARCH_ITEMS,
} from "~/components/settings/settingsSearch";
import {
  getChangedRegionFontLabels,
  REGION_FONT_SEARCH_IDS,
  RESET_REGION_FONTS,
} from "./regionFontSettings";

describe("region font restore defaults", () => {
  it("lists nothing while every region follows the Interface font", () => {
    expect(getChangedRegionFontLabels(DEFAULT_CLIENT_SETTINGS)).toEqual([]);
  });

  it("lists each changed row once, with the shared sidebar typeface on the projects row", () => {
    expect(
      getChangedRegionFontLabels({
        ...DEFAULT_CLIENT_SETTINGS,
        fontFamilySidebar: "Inter",
        fontSizeSidebarThreads: 13,
        fontSizeConversation: 18,
        fontFamilyConversation: "Georgia",
        fontSizeWorkLog: 12,
        fontFamilyChrome: "Menlo",
      }),
    ).toEqual([
      "Sidebar projects font",
      "Sidebar threads font",
      "Conversation font",
      "Work log font",
      "Menus and chrome font",
    ]);
  });

  it("resets every region setting to Follow Interface", () => {
    const changed = {
      ...DEFAULT_CLIENT_SETTINGS,
      fontSizeSidebarProjects: 20,
      fontSizeChrome: 14,
      fontFamilyWorkLog: "Menlo",
    };
    expect(getChangedRegionFontLabels({ ...changed, ...RESET_REGION_FONTS })).toEqual([]);
  });
});

describe("region font search", () => {
  it("finds each region row by its region name", () => {
    const firstFont = (query: string) =>
      searchSettings(query).find((item) => item.id.endsWith("-font"))?.id;
    expect(firstFont("sidebar projects")).toBe("sidebar-projects-font");
    expect(firstFont("sidebar threads")).toBe("sidebar-threads-font");
    expect(firstFont("conversation font")).toBe("conversation-font");
    expect(firstFont("work log")).toBe("work-log-font");
    expect(firstFont("command palette font")).toBe("chrome-font");
  });

  it("puts the rows on the Appearance page behind Separate fonts", () => {
    const ids = SETTINGS_SEARCH_ITEMS.map((item) => item.id);
    const typographyIds = searchSettings("Typography").map((item) => item.id);
    for (const id of REGION_FONT_SEARCH_IDS) {
      expect(ids).toContain(id);
      expect(typographyIds).toContain(id);
      expect(SETTINGS_SEARCH_ITEMS.find((item) => item.id === id)?.to).toBe("/settings/appearance");
      expect(isAdvancedTypographyTarget(id)).toBe(true);
    }
  });
});
