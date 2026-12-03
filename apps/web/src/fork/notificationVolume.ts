import {
  DEFAULT_NOTIFICATION_SOUND_VOLUME,
  MAX_NOTIFICATION_SOUND_VOLUME,
} from "@t3tools/contracts/settings";

// This file is imported by threadNotifications.ts, so it stays free of the settings store:
// `followNotificationSoundVolume` in fork/notificationSound.ts keeps the level current.
let volume: number = DEFAULT_NOTIFICATION_SOUND_VOLUME;

export function setNotificationSoundVolume(next: number): void {
  volume = next;
}

/** Squared: hearing is roughly logarithmic, so a straight slider would bunch its change at the bottom. */
function notificationSoundGain(percent: number): number {
  return (percent / 100) ** 2;
}

const gains = new WeakMap<AudioContext, GainNode>();

/**
 * Where a notification sound connects (13Z-912). At full volume it is the context's own output,
 * as upstream has it; below that, one gain node per context set to the current volume.
 */
export function forkNotificationOutput(context: AudioContext): AudioNode {
  if (volume >= MAX_NOTIFICATION_SOUND_VOLUME) return context.destination;
  let gain = gains.get(context);
  if (!gain) {
    gain = context.createGain();
    gain.connect(context.destination);
    gains.set(context, gain);
  }
  gain.gain.value = notificationSoundGain(volume);
  return gain;
}
