import {
  DEFAULT_NOTIFICATION_SOUND_VOLUME,
  type ClientSettings,
} from "@t3tools/contracts/settings";
import { msg } from "gt-react";
import { useSyncExternalStore } from "react";

import completionUrl from "../assets/notification-completion.mp3";
import {
  getClientSettings,
  subscribeClientSettings,
  updateClientSettings,
} from "../hooks/useSettings";
import type { MessageResolver } from "../i18n/messages";
import {
  forkNotificationAudio,
  hasNotificationSound,
  unlockNotificationAudio,
} from "../threadNotifications";
import { forkNotificationOutput, setNotificationSoundVolume } from "./notificationVolume";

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

// The level the slider was last released at, until the settings store holds it.
let unsavedVolume: number | null = null;
let savingVolume = false;
const unsavedVolumeListeners = new Set<() => void>();

// The one answer to "what is the volume": what plays and what the slider rests at.
function currentVolume(): number {
  return unsavedVolume ?? getClientSettings().notificationSoundVolume;
}

function applyVolume(): void {
  setNotificationSoundVolume(currentVolume());
}

function setUnsavedVolume(volume: number | null): void {
  unsavedVolume = volume;
  applyVolume();
  for (const listener of unsavedVolumeListeners) listener();
}

function subscribeVolume(listener: () => void): () => void {
  unsavedVolumeListeners.add(listener);
  const unsubscribeSettings = subscribeClientSettings(listener);
  return () => {
    unsavedVolumeListeners.delete(listener);
    unsubscribeSettings();
  };
}

/** The level the slider rests at: the one last released until the store holds it, then the store's. */
export function useNotificationVolume(): number {
  return useSyncExternalStore(subscribeVolume, currentVolume);
}

// One write at a time, the newest level last. The store's queue puts each waiting patch back over
// the snapshot when its turn comes, so a burst of queued levels would replay through the slider.
async function saveVolume(): Promise<void> {
  savingVolume = true;
  while (unsavedVolume !== null) {
    const volume = unsavedVolume;
    await updateClientSettings({ notificationSoundVolume: volume });
    if (unsavedVolume === volume) setUnsavedVolume(null);
  }
  savingVolume = false;
}

/**
 * The slider was released, or stepped by a key: the level applies at once, is heard, and is stored.
 * Moving the slider before that touches nothing here.
 */
export function commitNotificationVolume(volume: number): void {
  setUnsavedVolume(volume);
  void previewNotificationSound();
  if (!savingVolume) void saveVolume();
}

let previewSource: AudioBufferSourceNode | undefined;
let previewRequest = 0;

/**
 * Plays the completion sound at the current volume, muted or not: the listener asked to hear it.
 * It waits for a suspended context to resume, and a newer preview replaces one still playing, so
 * every release is heard at its own level. Alerts keep upstream's coalescing.
 */
async function previewNotificationSound(): Promise<void> {
  unlockNotificationAudio();
  const { context, load } = forkNotificationAudio();
  if (!context) return;
  previewRequest += 1;
  const request = previewRequest;
  try {
    const [buffer] = await Promise.all([load(context, completionUrl), context.resume()]);
    if (request !== previewRequest || context.state !== "running") return;
    previewSource?.stop();
    previewSource = context.createBufferSource();
    previewSource.buffer = buffer;
    previewSource.connect(forkNotificationOutput(context));
    previewSource.start();
  } catch {
    // Nothing to hear: the sound did not load, or the browser keeps the context suspended.
  }
}

/** Started once from appInit: notification sounds follow the stored volume from then on. */
export function followNotificationSoundVolume(): void {
  applyVolume();
  subscribeClientSettings(applyVolume);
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
