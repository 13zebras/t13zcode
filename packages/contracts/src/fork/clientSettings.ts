import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { ExternalMediaClientSettingsPatchFields } from "./externalMedia.ts";
import {
  NotificationSoundSettingsFields,
  NotificationSoundSettingsPatchFields,
} from "./notificationSound.ts";
import { RegionFontSettingsFields, RegionFontSettingsPatchFields } from "./regionFonts.ts";

/**
 * Device-local defaults the fork changes from upstream. Upstream's value is noted on each line;
 * put it back here to restore upstream's default. A stored value always wins over a default.
 */
export const forkClientSettingsDefaults = {
  /** The project-organised ("Boring") sidebar. Upstream: false. */
  boringSidebarEnabled: true,
  /** Two-line thread rows inside project folders. Upstream: false. */
  boringSidebarMultilineRows: true,
} as const;

/** Client settings only the fork has, spread into `ClientSettingsSchema`. */
export const ForkClientSettingsFields = {
  // Sparse show/hide overrides for the items on a thread row's second line. Missing ids use the
  // client's default, so a later default change still reaches everyone who never changed it.
  threadRowDetailsItems: Schema.Record(Schema.String, Schema.Boolean).pipe(
    Schema.withDecodingDefault(Effect.succeed({})),
  ),
  ...RegionFontSettingsFields,
  ...NotificationSoundSettingsFields,
};

/** Patch keys for the fork's client settings. Upstream's patch type is `Partial<ClientSettings>`, so only tests decode these. */
export const ForkClientSettingsPatchFields = {
  threadRowDetailsItems: Schema.optionalKey(Schema.Record(Schema.String, Schema.Boolean)),
  ...RegionFontSettingsPatchFields,
  ...NotificationSoundSettingsPatchFields,
  ...ExternalMediaClientSettingsPatchFields,
};
