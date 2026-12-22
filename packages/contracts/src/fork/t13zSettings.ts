import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { TrimmedString } from "../baseSchemas.ts";

/** The default for both timestamp patterns: `22:20:30 2026-12-21`. */
export const DEFAULT_T13Z_TIMESTAMP_PATTERN = "HH:mm:ss yyyy-MM-dd";

const Value = TrimmedString.check(Schema.isMaxLength(200));
const withDefault = (value: string) =>
  Value.pipe(Schema.withDecodingDefault(Effect.succeed(value)));

/**
 * The t13z settings page's values, kept on the server so every client of it shares them. Colours
 * are dark-theme only, by the owner's choice; the client applies only valid CSS colours.
 */
export const T13zServerSettingsFields = {
  t13zThreadTimestampPattern: withDefault(DEFAULT_T13Z_TIMESTAMP_PATTERN),
  t13zDetailsTimestampPattern: withDefault(DEFAULT_T13Z_TIMESTAMP_PATTERN),
  t13zTimestampColor: withDefault("hsl(350 100% 40%)"),
  t13zStartedAtColor: withDefault("hsl(110 100% 40%)"),
};

export const T13zServerSettingsPatchFields = {
  t13zThreadTimestampPattern: Schema.optionalKey(Value),
  t13zDetailsTimestampPattern: Schema.optionalKey(Value),
  t13zTimestampColor: Schema.optionalKey(Value),
  t13zStartedAtColor: Schema.optionalKey(Value),
};
