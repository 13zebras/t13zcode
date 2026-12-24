import {
  isManagedDriverAllowed as isAllowedByManagedPolicy,
  type ManagedPolicySummary,
} from "@t3tools/contracts/managedPolicy";
import { PROVIDER_DISPLAY_NAMES } from "@t3tools/contracts/model";
import type { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import { forkKeepsProvider, forkKeepsSourceControlHost } from "@t3tools/shared/fork/features";
import { forkIdentity } from "@t3tools/shared/fork/identity";
import { mSource, msg } from "gt-react";

import type { MessageResolver } from "~/i18n/messages";

/**
 * Whether the fork shows a provider driver. A dev build keeps the ACP registry, which runs the
 * Replay (dev) provider; the server makes the same exception on a dev server.
 */
export const forkShowsProvider = (driver: string) => forkKeepsProvider(driver, import.meta.env.DEV);

/**
 * The contracts check of whether a managed policy lets `driver` run, also false for a driver the
 * fork hides. Upstream's add-provider dialog, welcome page and provider cards import this one.
 */
export const isManagedDriverAllowed = (
  summary: ManagedPolicySummary | undefined,
  driver: ProviderDriverKind,
) => forkShowsProvider(driver) && isAllowedByManagedPolicy(summary, driver);

/**
 * Whether Settings > Providers lists a driver. A hidden one shows only when a thread's "Open
 * provider settings" targets one of its instances, so the card can say why it cannot run.
 */
export function forkShowsProviderSettings(
  driver: ProviderDriverKind,
  providerInstances: Readonly<Record<string, { readonly driver: string }>> | undefined,
  targetInstanceId: string | undefined,
) {
  if (forkShowsProvider(driver)) return true;
  if (targetInstanceId === undefined) return false;
  return (providerInstances?.[targetInstanceId]?.driver ?? targetInstanceId) === driver;
}

/** What a card or a thread's composer says about a provider the fork hides. */
export const forkProviderOffMessage = (provider: string, resolve: MessageResolver = mSource) =>
  resolve(msg`${{ app: forkIdentity.appName }} has the ${{ provider }} provider turned off.`);

/**
 * The composer's notice for a thread whose provider the fork hides, or null for any other. The
 * thread stays readable; it cannot continue with that provider.
 */
export function forkHiddenProviderNotice(
  entries: ReadonlyArray<{ readonly instanceId: string; readonly driverKind: ProviderDriverKind }>,
  instanceId: string | null | undefined,
  resolve: MessageResolver = mSource,
) {
  const driver = entries.find((candidate) => candidate.instanceId === instanceId)?.driverKind;
  return driver === undefined || forkShowsProvider(driver)
    ? null
    : forkProviderOffMessage(PROVIDER_DISPLAY_NAMES[driver] ?? driver, resolve);
}

/** The source-control hosts the fork keeps, for lists built from every host's definition. */
export const forkSourceControlDefinitions = sourceControlClients.definitions.filter((definition) =>
  forkKeepsSourceControlHost(definition.kind),
);
