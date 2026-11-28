import { assert, expect, it } from "@effect/vitest";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import type { AcpRegistryCatalog } from "@t3tools/provider-acp-registry/server/AcpRegistrySupport";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";

import { BUILT_IN_DRIVERS } from "../provider/builtInDrivers.ts";
import { buildUnavailableProviderSnapshot } from "../provider/unavailableProviderSnapshot.ts";
import { BUILT_IN_SOURCE_CONTROL_DRIVER_LIST } from "../sourceControl/sourceControlDefinitions.ts";
import { forkKeepsSourceControlHost } from "@t3tools/shared/fork/features";
import {
  forkBlockedProviderReason,
  withForkAcpRegistryRefusals,
  withForkDriverCheck,
  withoutForkHiddenProviders,
} from "./providers.ts";

const driver = ProviderDriverKind.make;
const noManagedPolicy = () => undefined;

it("lets the provider registry run only the providers the fork keeps", () => {
  const blocked = forkBlockedProviderReason(false, noManagedPolicy);
  const running = BUILT_IN_DRIVERS.filter((entry) => blocked(entry.driverKind) === undefined).map(
    (entry) => entry.driverKind,
  );
  expect(running).toEqual(["codex", "claudeAgent", "opencode", "antigravity", "pi"]);
  expect(blocked(driver("cursor"))).toBe("T13Z Code has the Cursor provider turned off.");
  expect(blocked(driver("acpRegistry"))).toBe(
    "T13Z Code has the ACP Registry provider turned off.",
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
  expect(blocked(driver("cursor"))).toBe("T13Z Code has the Cursor provider turned off.");

  const allowed = withForkDriverCheck((candidate) => candidate !== "codex");
  expect(allowed(driver("codex"))).toBe(false);
  expect(allowed(driver("claudeAgent"))).toBe(true);
  expect(allowed(driver("cursor"))).toBe(false);
});

it("lists only GitHub and GitLab among the server's source-control drivers", () => {
  expect(
    BUILT_IN_SOURCE_CONTROL_DRIVER_LIST.filter((entry) =>
      forkKeepsSourceControlHost(entry.kind),
    ).map((entry) => entry.kind),
  ).toEqual(["github", "gitlab"]);
});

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
