import type { ClientSettings } from "@t3tools/contracts/settings";

import { appearanceFontStack } from "~/appearanceFonts";

/**
 * Each region setting and the name fork.css reads it by: `--fork-<name>` holds the value and the
 * empty attribute `data-fork-<name>` on <html> switches the region's rules on (fork/FORK.md, "Region fonts").
 */
const SIZE_VARIABLES = [
  ["fontSizeSidebarProjects", "sidebar-projects-size"],
  ["fontSizeSidebarThreads", "sidebar-threads-size"],
  ["fontSizeConversation", "conversation-size"],
  ["fontSizeWorkLog", "worklog-size"],
  ["fontSizeChrome", "chrome-size"],
] as const;

const FAMILY_VARIABLES = [
  ["fontFamilySidebar", "sidebar-font"],
  ["fontFamilyConversation", "conversation-font"],
  ["fontFamilyWorkLog", "worklog-font"],
  ["fontFamilyChrome", "chrome-font"],
] as const;

type RegionFontKey = (typeof SIZE_VARIABLES)[number][0] | (typeof FAMILY_VARIABLES)[number][0];

export type RegionFontSettings = Pick<ClientSettings, RegionFontKey>;

const REGION_FONT_KEYS: ReadonlyArray<RegionFontKey> = [
  ...SIZE_VARIABLES.map(([key]) => key),
  ...FAMILY_VARIABLES.map(([key]) => key),
];

// Resolved on <html>, so a family the browser lacks falls back to the Interface typeface.
const FAMILY_FALLBACK = "var(--font-sans)";

/**
 * The function appInit.tsx calls on every settings or Separate fonts change. It writes the
 * region variables only when a region setting or Separate fonts changed since its last write.
 */
export function createRegionFontApplier(root: HTMLElement) {
  let applied: { readonly settings: RegionFontSettings; readonly separateFonts: boolean } | null =
    null;
  return (settings: RegionFontSettings, separateFonts: boolean): void => {
    if (
      applied !== null &&
      applied.separateFonts === separateFonts &&
      REGION_FONT_KEYS.every((key) => applied?.settings[key] === settings[key])
    ) {
      return;
    }
    applied = { settings, separateFonts };
    applyRegionFontVariables(root, settings, separateFonts);
  };
}

/**
 * Writes the region sizes and typefaces onto <html>, or removes them for "Follow Interface".
 * With Separate fonts off every region follows the Interface, as the Prompt font does upstream.
 */
export function applyRegionFontVariables(
  root: HTMLElement,
  settings: RegionFontSettings,
  separateFonts: boolean,
): void {
  for (const [key, name] of SIZE_VARIABLES) {
    const size = separateFonts ? settings[key] : null;
    writeRegionVariable(root, name, size === null ? null : `${size}px`);
  }
  for (const [key, name] of FAMILY_VARIABLES) {
    const family = separateFonts ? settings[key] : null;
    const stack = family === null ? null : appearanceFontStack(family, FAMILY_FALLBACK);
    // A value that names no family comes back as the fallback alone, which is the Interface's.
    writeRegionVariable(root, name, stack === FAMILY_FALLBACK ? null : stack);
  }
}

function writeRegionVariable(root: HTMLElement, name: string, value: string | null): void {
  if (value === null) {
    root.style.removeProperty(`--fork-${name}`);
    root.removeAttribute(`data-fork-${name}`);
  } else {
    root.style.setProperty(`--fork-${name}`, value);
    root.setAttribute(`data-fork-${name}`, "");
  }
}
