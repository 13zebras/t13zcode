import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

/** The largest size any typography setting allows. Upstream: 20, and 18 for Code. */
export const FORK_MAX_FONT_SIZE = 24;

export const MIN_REGION_FONT_SIZE = 12;
export const RegionFontSize = Schema.Int.check(
  Schema.isBetween({ minimum: MIN_REGION_FONT_SIZE, maximum: FORK_MAX_FONT_SIZE }),
);
export type RegionFontSize = typeof RegionFontSize.Type;

// Same rule as `FontFamilyPreference` in settings.ts, which imports this file.
const RegionFontFamily = Schema.String.check(Schema.isMaxLength(200));

// null means "Follow Interface": the region uses the Interface size or typeface.
const RegionSizeSetting = Schema.NullOr(RegionFontSize).pipe(
  Schema.withDecodingDefault(Effect.succeed(null)),
);
const RegionFamilySetting = Schema.NullOr(RegionFontFamily).pipe(
  Schema.withDecodingDefault(Effect.succeed(null)),
);

/** Device-local size and typeface per region; spread into `ForkClientSettingsFields`. */
export const RegionFontSettingsFields = {
  fontSizeSidebarProjects: RegionSizeSetting,
  fontSizeSidebarThreads: RegionSizeSetting,
  fontSizeConversation: RegionSizeSetting,
  fontSizeWorkLog: RegionSizeSetting,
  fontSizeChrome: RegionSizeSetting,
  /** Shared by Sidebar projects and Sidebar threads. */
  fontFamilySidebar: RegionFamilySetting,
  fontFamilyConversation: RegionFamilySetting,
  fontFamilyWorkLog: RegionFamilySetting,
  fontFamilyChrome: RegionFamilySetting,
};

const RegionSizePatch = Schema.optionalKey(Schema.NullOr(RegionFontSize));
const RegionFamilyPatch = Schema.optionalKey(Schema.NullOr(RegionFontFamily));

export const RegionFontSettingsPatchFields = {
  fontSizeSidebarProjects: RegionSizePatch,
  fontSizeSidebarThreads: RegionSizePatch,
  fontSizeConversation: RegionSizePatch,
  fontSizeWorkLog: RegionSizePatch,
  fontSizeChrome: RegionSizePatch,
  fontFamilySidebar: RegionFamilyPatch,
  fontFamilyConversation: RegionFamilyPatch,
  fontFamilyWorkLog: RegionFamilyPatch,
  fontFamilyChrome: RegionFamilyPatch,
};
