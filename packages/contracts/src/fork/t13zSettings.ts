import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { TrimmedString } from "../baseSchemas.ts";

/** The default for both timestamp patterns: `22:20:30 2026-12-21`. */
export const DEFAULT_T13Z_TIMESTAMP_PATTERN = "HH:mm:ss yyyy-MM-dd";

/** The default accent colour for question boxes in the timeline (dark magenta). */
export const DEFAULT_T13Z_QUESTION_BOX_COLOR = "hsl(324 78% 59%)";

/** The number of days suggested when auto-archiving settled threads is switched on. */
export const DEFAULT_T13Z_AUTO_ARCHIVE_SETTLED_DAYS = 30;

export const T13zAutoArchiveSettledAfterDays = Schema.Int.check(
  Schema.isGreaterThanOrEqualTo(1),
  Schema.isLessThanOrEqualTo(3650),
);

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
  t13zQuestionBoxColor: withDefault(DEFAULT_T13Z_QUESTION_BOX_COLOR),
  t13zAutoArchiveSettledAfterDays: Schema.NullOr(T13zAutoArchiveSettledAfterDays).pipe(
    Schema.withDecodingDefault(Effect.succeed(null)),
  ),
};

export const T13zServerSettingsPatchFields = {
  t13zThreadTimestampPattern: Schema.optionalKey(Value),
  t13zDetailsTimestampPattern: Schema.optionalKey(Value),
  t13zTimestampColor: Schema.optionalKey(Value),
  t13zStartedAtColor: Schema.optionalKey(Value),
  t13zQuestionBoxColor: Schema.optionalKey(Value),
  t13zAutoArchiveSettledAfterDays: Schema.optionalKey(
    Schema.NullOr(T13zAutoArchiveSettledAfterDays),
  ),
};
