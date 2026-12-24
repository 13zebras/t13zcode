import type { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { isProviderAvailable, type ServerProvider } from "@t3tools/contracts/server";
import {
  AcpRegistryError,
  type AcpRegistryCatalog,
} from "@t3tools/provider-acp-registry/server/AcpRegistrySupport";
import { forkKeepsProvider, forkProviderOffReason } from "@t3tools/shared/fork/features";
import * as Effect from "effect/Effect";

import { knownDriverLabels } from "../policy/managedProviders.ts";

const ACP_REGISTRY_DRIVER = "acpRegistry";

/** A server run from source with `vp run dev`, which seeds the Replay (dev) provider. */
export const isForkDevServer = (config: { readonly devUrl: URL | undefined }) =>
  config.devUrl !== undefined;

const labelFor = (driver: string) =>
  knownDriverLabels().find((known) => known.driver === driver)?.label ?? driver;

/**
 * Why the provider registry does not run `driver`: the fork hides it, or the managed policy's
 * allow-list leaves it out. A driver runs only when both allow it. Its instances stay listed as
 * unavailable, so threads that used it still open and say why.
 */
export const forkBlockedProviderReason =
  (devServer: boolean, managedReason: (driver: ProviderDriverKind) => string | undefined) =>
  (driver: ProviderDriverKind) =>
    forkProviderOffReason(driver, labelFor(driver), devServer) ?? managedReason(driver);

/** Whether the Usage page reads a driver's local transcripts or usage stores. */
export const forkReadsUsageOf = (driver: { readonly driverKind: ProviderDriverKind }) =>
  forkKeepsProvider(driver.driverKind);

/** The managed allow-list narrowed to the providers the fork keeps. */
export const withForkDriverCheck =
  (isDriverAllowed: (driver: ProviderDriverKind) => boolean, devServer: boolean) =>
  (driver: ProviderDriverKind) =>
    forkKeepsProvider(driver, devServer) && isDriverAllowed(driver);

/**
 * The ACP registry catalog as the browser's RPC methods see it. While the fork hides the ACP
 * registry, searching it and installing from it refuse, so nothing fetches its index.
 */
export function withForkAcpRegistryRefusals(
  catalog: AcpRegistryCatalog["Service"],
  devServer: boolean,
): AcpRegistryCatalog["Service"] {
  const detail = forkProviderOffReason(
    ACP_REGISTRY_DRIVER,
    labelFor(ACP_REGISTRY_DRIVER),
    devServer,
  );
  if (detail === undefined) return catalog;
  const off = Effect.fail(new AcpRegistryError({ reason: "registry_unavailable", detail }));
  return { ...catalog, search: () => off, prepare: () => off, refreshIndex: () => off };
}

const isForkHiddenDriver = (driver: string) =>
  !forkKeepsProvider(driver) && knownDriverLabels().some((known) => known.driver === driver);

/**
 * Providers as agents see them in `orchestrator_capabilities` and delegate targets. One the fork
 * hides is left out unless it runs, as the ACP registry does on a dev server. Drivers this build
 * does not know stay listed as unavailable, as upstream lists them.
 */
export const withoutForkHiddenProviders = (providers: ReadonlyArray<ServerProvider>) =>
  providers.filter(
    (provider) => isProviderAvailable(provider) || !isForkHiddenDriver(provider.driver),
  );
