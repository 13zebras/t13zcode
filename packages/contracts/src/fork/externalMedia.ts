import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

/**
 * The fork's client setting for remote media in rendered Markdown. Off, an image, video or audio
 * file from another host waits for a click; on, it loads as soon as it renders, as upstream does.
 */
export const ExternalMediaClientSettingsFields = {
  loadExternalMediaAutomatically: Schema.Boolean.pipe(
    Schema.withDecodingDefault(Effect.succeed(false)),
  ),
};

export const ExternalMediaClientSettingsPatchFields = {
  loadExternalMediaAutomatically: Schema.optionalKey(Schema.Boolean),
};
