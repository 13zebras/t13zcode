import { forkIdentity } from "./identity.ts";
import { forkPolicy, forkProviderDrivers, forkSourceControlHosts } from "./policy.ts";

interface FeatureSettings {
  readonly guestSharingEnabled: boolean;
  readonly linkedEnvironmentsEnabled: boolean;
  readonly enablePreviewTunnel: boolean;
  readonly enableDeviceSupport: boolean;
  readonly enableAgentDeviceAccess: boolean;
  readonly simlockDeviceHostsEnabled: boolean;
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
    enableDeviceSupport: forkPolicy.devices && settings.enableDeviceSupport,
    enableAgentDeviceAccess: forkPolicy.devices && settings.enableAgentDeviceAccess,
    simlockDeviceHostsEnabled: forkPolicy.devices && settings.simlockDeviceHostsEnabled,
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

/** What a server or desktop refusal says about a feature the fork turns off. */
export const forkFeatureOffMessage = (feature: string) =>
  `${forkIdentity.appName} has ${feature} turned off.`;

const ACP_REGISTRY_DRIVER = "acpRegistry";

/**
 * Whether the fork shows a provider driver. `devBuild` keeps the ACP registry driver too, since
 * the Replay (dev) provider that dev servers seed runs on it.
 */
export const forkKeepsProvider = (driver: string, devBuild = false) =>
  forkProviderDrivers.includes(driver) || (devBuild && driver === ACP_REGISTRY_DRIVER);

/** What the server says about a provider the fork hides, or undefined when it is kept. */
export const forkProviderOffReason = (driver: string, label: string, devBuild = false) =>
  forkKeepsProvider(driver, devBuild) ? undefined : forkFeatureOffMessage(`the ${label} provider`);

export const forkKeepsSourceControlHost = (kind: string) => forkSourceControlHosts.includes(kind);
