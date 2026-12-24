import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, expect, it } from "@effect/vitest";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { VcsProcessSpawnError } from "@t3tools/contracts/vcs";
import type { AcpRegistryCatalog } from "@t3tools/provider-acp-registry/server/AcpRegistrySupport";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";

import { BUILT_IN_DRIVERS, BUILT_IN_USAGE_DRIVERS } from "../provider/builtInDrivers.ts";
import { buildUnavailableProviderSnapshot } from "../provider/unavailableProviderSnapshot.ts";
import * as FeatureFlags from "@t3tools/shared/FeatureFlags";
import * as Layer from "effect/Layer";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as ServerSettings from "../serverSettings.ts";
import * as SourceControlBuiltInDrivers from "../sourceControl/builtInDrivers.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as VcsDriverRegistry from "../vcs/VcsDriverRegistry.ts";
import * as VcsProcess from "../vcs/VcsProcess.ts";
import {
  forkBlockedProviderReason,
  forkReadsUsageOf,
  withForkAcpRegistryRefusals,
  withForkDriverCheck,
  withoutForkHiddenProviders,
} from "./providers.ts";

const driver = ProviderDriverKind.make;
// Building the host reads every method of these services up front; none of them runs.
const unusedService = <I, S>(service: Context.Key<I, S>) =>
  Layer.succeed(
    service,
    new Proxy({}, { get: (_, name) => () => Effect.die(`unused ${String(name)}`) }) as S,
  );
const noManagedPolicy = () => undefined;

it("lets the provider registry run only the providers the fork keeps", () => {
  const blocked = forkBlockedProviderReason(false, noManagedPolicy);
  const running = BUILT_IN_DRIVERS.filter((entry) => blocked(entry.driverKind) === undefined).map(
    (entry) => entry.driverKind,
  );
  expect(running).toEqual(["codex", "claudeAgent", "opencode", "antigravity", "pi"]);
  expect(blocked(driver("cursor"))).toBe("t13z Code has the Grok Build provider turned off.");
  expect(blocked(driver("acpRegistry"))).toBe(
    "t13z Code has the ACP Registry provider turned off.",
  );
});

it("keeps the ACP registry running on a dev server for the Replay (dev) provider", () => {
  const blocked = forkBlockedProviderReason(true, noManagedPolicy);
  expect(blocked(driver("acpRegistry"))).toBeUndefined();
  expect(blocked(driver("grok"))).toBeDefined();
});

it("runs a provider only when the managed policy allows it too", () => {
  const blocked = forkBlockedProviderReason(false, (candidate) =>
    candidate === "codex" ? "Acme's policy does not allow the Codex provider." : undefined,
  );
  expect(blocked(driver("codex"))).toBe("Acme's policy does not allow the Codex provider.");
  expect(blocked(driver("claudeAgent"))).toBeUndefined();
  expect(blocked(driver("cursor"))).toBe("t13z Code has the Grok Build provider turned off.");

  const allowed = withForkDriverCheck((candidate) => candidate !== "codex", false);
  expect(allowed(driver("codex"))).toBe(false);
  expect(allowed(driver("claudeAgent"))).toBe(true);
  expect(allowed(driver("cursor"))).toBe(false);
  expect(allowed(driver("acpRegistry"))).toBe(false);
});

it("keeps a text-generation setting on Replay (dev) on a dev server", () => {
  const allowed = withForkDriverCheck(() => true, true);
  expect(allowed(driver("acpRegistry"))).toBe(true);
  expect(allowed(driver("cursor"))).toBe(false);
});

it("leaves the Cursor, Grok and Muse usage readers unread", () => {
  const read = BUILT_IN_USAGE_DRIVERS.filter(forkReadsUsageOf).map((entry) => entry.driverKind);
  expect(read).toEqual(["claudeAgent", "codex", "pi", "opencode", "antigravity"]);
});

it.effect("builds source-control drivers only for GitHub and GitLab", () =>
  Effect.gen(function* () {
    const drivers = yield* SourceControlBuiltInDrivers.SourceControlDrivers;
    assert.deepEqual([...drivers.kinds].map(String), ["github", "gitlab"]);
  }).pipe(
    Effect.provide(
      SourceControlBuiltInDrivers.layer.pipe(
        Layer.provide(
          Layer.mergeAll(
            FeatureFlags.layerTest(),
            FetchHttpClient.layer,
            NodeServices.layer,
            NodeCrypto.layer,
            ServerSettings.layerTest({}),
            Layer.mock(VcsProcess.VcsProcess)({
              run: (input) =>
                Effect.fail(new VcsProcessSpawnError({ ...input, cause: "no processes here" })),
            }),
            unusedService(GitVcsDriver.GitVcsDriver),
            unusedService(VcsDriverRegistry.VcsDriverRegistry),
          ),
        ),
      ),
    ),
  ),
);

it.effect("refuses ACP registry searches and installs, so nothing fetches its index", () =>
  Effect.gen(function* () {
    const reached: string[] = [];
    const reach = (name: string) => () => Effect.sync(() => void reached.push(name)) as never;
    const catalog = {
      search: reach("search"),
      prepare: reach("prepare"),
      refreshIndex: reach("refreshIndex"),
      uninstallManagedBinary: reach("uninstallManagedBinary"),
    } as unknown as AcpRegistryCatalog["Service"];

    const refused = withForkAcpRegistryRefusals(catalog, false);
    const fails = <E>(request: Effect.Effect<unknown, E>) =>
      Effect.map(Effect.exit(request), Exit.isFailure);
    assert.isTrue(yield* fails(refused.search({} as never)));
    assert.isTrue(yield* fails(refused.prepare({} as never)));
    assert.isTrue(yield* fails(refused.refreshIndex()));
    assert.deepEqual(reached, []);

    assert.strictEqual(withForkAcpRegistryRefusals(catalog, true), catalog);
  }),
);

it.effect("leaves the providers the fork hides out of what agents see", () =>
  Effect.gen(function* () {
    const snapshot = (driverKind: string, available = false) =>
      buildUnavailableProviderSnapshot({
        driverKind,
        instanceId: ProviderInstanceId.make(driverKind),
        reason: "Not running.",
        checkedAt: "2026-11-28T00:00:00.000Z",
      }).pipe(
        Effect.map((provider) => (available ? { ...provider, availability: undefined } : provider)),
      );
    const providers = [
      yield* snapshot("codex"),
      yield* snapshot("cursor"),
      yield* snapshot("acpRegistry", true),
      yield* snapshot("notInThisBuild"),
    ];
    expect(withoutForkHiddenProviders(providers).map((provider) => provider.driver)).toEqual([
      "codex",
      "acpRegistry",
      "notInThisBuild",
    ]);
  }),
);
