import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SchemaTransformation from "effect/SchemaTransformation";

export const MIN_NOTIFICATION_SOUND_VOLUME = 5;
export const MAX_NOTIFICATION_SOUND_VOLUME = 100;
export const NOTIFICATION_SOUND_VOLUME_STEP = 5;
/** Upstream has no volume: its alerts play at full level. */
export const DEFAULT_NOTIFICATION_SOUND_VOLUME = 100;

/** Notification sound level in percent. Mute is the sound half of `notificationMode`, not 0. */
export const NotificationSoundVolume = Schema.Int.check(
  Schema.isBetween({
    minimum: MIN_NOTIFICATION_SOUND_VOLUME,
    maximum: MAX_NOTIFICATION_SOUND_VOLUME,
  }),
);
export type NotificationSoundVolume = typeof NotificationSoundVolume.Type;

/** A number is rounded and clamped into range; anything else is the default. */
function normalizeNotificationSoundVolume(raw: unknown): NotificationSoundVolume {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return DEFAULT_NOTIFICATION_SOUND_VOLUME;
  return Math.min(
    MAX_NOTIFICATION_SOUND_VOLUME,
    Math.max(MIN_NOTIFICATION_SOUND_VOLUME, Math.round(raw)),
  );
}

// Decodes from unknown so a stored value this build cannot read (hand-edited, or written by
// another build) never fails the rest of the client settings.
const StoredNotificationSoundVolume = Schema.optionalKey(Schema.Unknown).pipe(
  Schema.decodeTo(
    NotificationSoundVolume,
    SchemaTransformation.transformOptional<NotificationSoundVolume, unknown>({
      decode: (raw) => Option.some(normalizeNotificationSoundVolume(Option.getOrUndefined(raw))),
      encode: (volume) => volume,
    }),
  ),
);

/** The fork's device-local notification sound level; spread into `ForkClientSettingsFields`. */
export const NotificationSoundSettingsFields = {
  notificationSoundVolume: StoredNotificationSoundVolume,
};

export const NotificationSoundSettingsPatchFields = {
  notificationSoundVolume: Schema.optionalKey(NotificationSoundVolume),
};
