import {
  DEFAULT_NOTIFICATION_SOUND_VOLUME,
  type ClientSettings,
} from "@t3tools/contracts/settings";
import { msg } from "gt-react";

import {
  getClientSettings,
  subscribeClientSettings,
  updateClientSettings,
} from "../hooks/useSettings";
import type { MessageResolver } from "../i18n/messages";
import {
  hasNotificationSound,
  playNotificationSound,
  unlockNotificationAudio,
} from "../threadNotifications";
import { setNotificationSoundVolume } from "./notificationVolume";

type NotificationMode = ClientSettings["notificationMode"];

const SOUND_TOGGLED = {
  off: "sound",
  sound: "off",
  notifications: "notifications-and-sound",
  "notifications-and-sound": "notifications",
} as const satisfies Record<NotificationMode, NotificationMode>;

/**
 * Mute is the sound half of `notificationMode` (13Z-912), so the sidebar button and Settings >
 * Thread notifications are one value. The notifications half is left as it was.
 */
export function toggleNotificationSound(mode: NotificationMode): NotificationMode {
  return SOUND_TOGGLED[mode];
}

/** Called from a click or key press, which is also what lets the browser play later alerts. */
export function toggleNotificationMute(): Promise<void> {
  const notificationMode = toggleNotificationSound(getClientSettings().notificationMode);
  if (hasNotificationSound(notificationMode)) unlockNotificationAudio();
  return updateClientSettings({ notificationMode });
}

/** Stores the level and applies it at once, so a sound played right after uses it. */
export function setNotificationVolume(notificationSoundVolume: number): void {
  setNotificationSoundVolume(notificationSoundVolume);
  void updateClientSettings({ notificationSoundVolume });
}

/** Plays the completion sound at the current volume, muted or not: the listener asked to hear it. */
export function previewNotificationSound(): void {
  unlockNotificationAudio();
  void playNotificationSound("completion", () => true);
}

/** Started once from appInit: notification sounds follow the stored volume from then on. */
export function followNotificationSoundVolume(): void {
  const apply = () => setNotificationSoundVolume(getClientSettings().notificationSoundVolume);
  apply();
  subscribeClientSettings(apply);
}

// The volume has no Settings row of its own, so these two put it into Settings > Restore defaults.
export function changedNotificationVolumeLabels(
  settings: Pick<ClientSettings, "notificationSoundVolume">,
  resolve: MessageResolver,
): string[] {
  return settings.notificationSoundVolume === DEFAULT_NOTIFICATION_SOUND_VOLUME
    ? []
    : [resolve(msg("Notification volume"))];
}

export const NOTIFICATION_SOUND_DEFAULT_SETTINGS = {
  notificationSoundVolume: DEFAULT_NOTIFICATION_SOUND_VOLUME,
};
