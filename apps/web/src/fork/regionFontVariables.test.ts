import { describe, expect, it } from "vite-plus/test";

import { RESET_REGION_FONTS } from "./regionFontSettings";
import { DEFAULT_CLIENT_SETTINGS, type ClientSettings } from "@t3tools/contracts/settings";

import {
  applyRegionFontVariables,
  createRegionFontApplier,
  type RegionFontSettings,
} from "./regionFontVariables";

// Just the part of <html> the apply function writes to.
function fakeRoot() {
  const properties = new Map<string, string>();
  const attributes = new Map<string, string>();
  let writes = 0;
  const root = {
    style: {
      setProperty: (name: string, value: string) => void (writes++, properties.set(name, value)),
      removeProperty: (name: string) => void (writes++, properties.delete(name)),
    },
    setAttribute: (name: string, value: string) => void (writes++, attributes.set(name, value)),
    removeAttribute: (name: string) => void (writes++, attributes.delete(name)),
  };
  return {
    element: root as unknown as HTMLElement,
    properties: () => Object.fromEntries(properties),
    attributes: () => Object.fromEntries(attributes),
    writes: () => writes,
  };
}

const followAll: RegionFontSettings = RESET_REGION_FONTS;

const everyRegionSet: RegionFontSettings = {
  fontSizeSidebarProjects: 12,
  fontSizeSidebarThreads: 13,
  fontSizeConversation: 18,
  fontSizeWorkLog: 14,
  fontSizeChrome: 24,
  fontFamilySidebar: "Inter",
  fontFamilyConversation: "Iowan Old Style, Georgia",
  fontFamilyWorkLog: "monospace",
  fontFamilyChrome: "'Avenir Next'",
};

describe("applyRegionFontVariables", () => {
  it("sets each region's property and switches its rules on", () => {
    const root = fakeRoot();
    applyRegionFontVariables(root.element, everyRegionSet, true);
    expect(root.properties()).toEqual({
      "--fork-sidebar-projects-size": "12px",
      "--fork-sidebar-threads-size": "13px",
      "--fork-conversation-size": "18px",
      "--fork-worklog-size": "14px",
      "--fork-chrome-size": "24px",
      "--fork-sidebar-font": "Inter, var(--font-sans)",
      "--fork-conversation-font": '"Iowan Old Style", Georgia, var(--font-sans)',
      "--fork-worklog-font": "monospace, var(--font-sans)",
      "--fork-chrome-font": "'Avenir Next', var(--font-sans)",
    });
    expect(root.attributes()).toEqual({
      "data-fork-sidebar-projects-size": "",
      "data-fork-sidebar-threads-size": "",
      "data-fork-conversation-size": "",
      "data-fork-worklog-size": "",
      "data-fork-chrome-size": "",
      "data-fork-sidebar-font": "",
      "data-fork-conversation-font": "",
      "data-fork-worklog-font": "",
      "data-fork-chrome-font": "",
    });
  });

  it("removes the property and the attribute for Follow Interface", () => {
    const root = fakeRoot();
    applyRegionFontVariables(root.element, everyRegionSet, true);
    applyRegionFontVariables(root.element, followAll, true);
    expect(root.properties()).toEqual({});
    expect(root.attributes()).toEqual({});
  });

  it("treats every region as Follow Interface while Separate fonts is off", () => {
    const root = fakeRoot();
    applyRegionFontVariables(root.element, everyRegionSet, true);
    applyRegionFontVariables(root.element, everyRegionSet, false);
    expect(root.properties()).toEqual({});
    expect(root.attributes()).toEqual({});
  });

  it("treats a typeface that names no family as Follow Interface", () => {
    const root = fakeRoot();
    applyRegionFontVariables(root.element, { ...followAll, fontFamilyConversation: " , " }, true);
    expect(root.properties()).toEqual({});
    expect(root.attributes()).toEqual({});
  });

  it("changing one region leaves the others alone", () => {
    const root = fakeRoot();
    applyRegionFontVariables(root.element, { ...followAll, fontSizeChrome: 20 }, true);
    applyRegionFontVariables(
      root.element,
      { ...followAll, fontSizeChrome: 20, fontSizeWorkLog: 15 },
      true,
    );
    expect(root.properties()).toEqual({
      "--fork-chrome-size": "20px",
      "--fork-worklog-size": "15px",
    });
    expect(root.attributes()).toEqual({
      "data-fork-chrome-size": "",
      "data-fork-worklog-size": "",
    });
  });
});

describe("createRegionFontApplier, as appInit.tsx calls it", () => {
  const settings = { ...DEFAULT_CLIENT_SETTINGS, fontSizeConversation: 20 };

  it("writes a region set while Separate fonts is on", () => {
    const root = fakeRoot();
    createRegionFontApplier(root.element)(settings, true);
    expect(root.properties()).toEqual({ "--fork-conversation-size": "20px" });
    expect(root.attributes()).toEqual({ "data-fork-conversation-size": "" });
  });

  it("does not write again when only an unrelated setting changed", () => {
    const root = fakeRoot();
    const apply = createRegionFontApplier(root.element);
    apply(settings, true);
    const writes = root.writes();
    // The whole client settings object, as appInit.tsx passes it.
    const widerChat: ClientSettings = { ...settings, chatWidth: "full" };
    apply(widerChat, true);
    apply({ ...settings }, true);
    expect(root.writes()).toBe(writes);
  });

  it("writes again when a region setting changes", () => {
    const root = fakeRoot();
    const apply = createRegionFontApplier(root.element);
    apply(settings, true);
    apply({ ...settings, fontSizeConversation: 22 }, true);
    expect(root.properties()).toEqual({ "--fork-conversation-size": "22px" });
  });

  it("removes every region when Separate fonts is turned off, and restores them when on", () => {
    const root = fakeRoot();
    const apply = createRegionFontApplier(root.element);
    apply(settings, true);
    apply(settings, false);
    expect(root.properties()).toEqual({});
    expect(root.attributes()).toEqual({});
    apply(settings, true);
    expect(root.attributes()).toEqual({ "data-fork-conversation-size": "" });
  });
});
