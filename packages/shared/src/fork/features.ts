import { forkPolicy } from "./policy.ts";

interface FeatureSettings {
  readonly guestSharingEnabled: boolean;
  readonly linkedEnvironmentsEnabled: boolean;
  readonly enablePreviewTunnel: boolean;
}

/**
 * Turns off the server settings of features the fork disables. The server lays this over
 * every settings value it hands out, so a stored `true` stays on disk but has no effect.
 */
export function withForkFeatureSettings<T extends FeatureSettings>(settings: T): T {
  const clamped = {
    guestSharingEnabled: forkPolicy.guestLinks && settings.guestSharingEnabled,
    linkedEnvironmentsEnabled: forkPolicy.remoteEnvironments && settings.linkedEnvironmentsEnabled,
    enablePreviewTunnel: forkPolicy.previewTunnel && settings.enablePreviewTunnel,
  };
  return Object.entries(clamped).every(
    ([key, value]) => settings[key as keyof FeatureSettings] === value,
  )
    ? settings
    : { ...settings, ...clamped };
}

/**
 * Removes every T3 Connect setting (Clerk, relay and relay tracing) from the build
 * environment when cloud sign-in is off, so no build embeds them.
 */
export function withoutForkCloudConfig<T extends Record<string, string | undefined>>(env: T): T {
  if (forkPolicy.cloudSignIn) return env;
  return Object.fromEntries(Object.entries(env).filter(([key]) => !CLOUD_KEY.test(key))) as T;
}

const CLOUD_KEY = /^(?:VITE_|EXPO_PUBLIC_)?(?:T3CODE_)?(?:CLERK|RELAY)_/u;
