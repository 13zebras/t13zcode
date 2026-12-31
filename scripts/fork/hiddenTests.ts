import {
  forkPolicy,
  forkProviderDrivers,
  forkSourceControlHosts,
} from "@t3tools/shared/fork/policy";

type HiddenTestOptions = {
  readonly policy?: typeof forkPolicy;
  readonly providerDrivers?: ReadonlyArray<string>;
  readonly sourceControlHosts?: ReadonlyArray<string>;
};

const FORK_OWNED_TEST = /(?:^|\/)fork\/|\.fork\.test\./;

const HIDDEN_PROVIDER_PREFIXES: ReadonlyArray<readonly [string, string]> = [
  ["packages/provider-cursor/", "cursor"],
  ["packages/provider-muse/", "muse"],
  ["apps/server/replays/Muse.replay.test.ts", "muse"],
  ["packages/provider-kiro/", "kiro"],
  ["apps/server/replays/Kiro.replay.test.ts", "kiro"],
  ["packages/provider-fx/", "fx"],
  ["packages/provider-grok/", "grok"],
];

const HIDDEN_SOURCE_CONTROL_PREFIXES: ReadonlyArray<readonly [string, string]> = [
  ["packages/source-control-azure-devops/", "azure-devops"],
  ["packages/source-control-bitbucket/", "bitbucket"],
  ["packages/source-control-bitbucket-data-center/", "bitbucket-data-center"],
  ["packages/source-control-forgejo/", "forgejo"],
  ["packages/source-control-gitcafe/", "gitcafe"],
  ["packages/source-control-cursor-origin/", "cursor-origin"],
  ["packages/source-control-tanstack-source/", "tanstack-source"],
];

/**
 * True for upstream test files that live entirely inside a feature, provider, or source-control
 * host disabled in `packages/shared/src/fork/policy.ts`. Never matches fork-owned tests (`fork/`,
 * `*.fork.test.*`) or mixed files that also test visible features.
 */
export function isHiddenForkTest(file: string, options: HiddenTestOptions = {}): boolean {
  const normalized = file.replaceAll("\\", "/");
  if (FORK_OWNED_TEST.test(normalized)) return false;

  const policy = options.policy ?? forkPolicy;
  const drivers = new Set(options.providerDrivers ?? forkProviderDrivers);
  const hosts = new Set(options.sourceControlHosts ?? forkSourceControlHosts);

  if (
    !policy.cloudSignIn &&
    !policy.networkAccess &&
    (normalized.startsWith("apps/server/src/cloud/") ||
      normalized.startsWith("apps/server/src/relay/") ||
      normalized.startsWith("infra/relay/"))
  ) {
    return true;
  }
  if (!policy.cloudSignIn && normalized === "apps/desktop/src/app/DesktopClerk.test.ts") {
    return true;
  }
  if (!policy.guestLinks && normalized.startsWith("apps/server/src/guest/")) return true;
  if (!policy.devices && normalized.startsWith("apps/server/src/device/")) return true;
  if (
    !policy.issues &&
    (normalized.startsWith("apps/server/src/issue/") ||
      normalized.startsWith("packages/issue-tracker-"))
  ) {
    return true;
  }
  if (!policy.workflows && normalized.startsWith("apps/server/src/workflows/")) return true;
  if (
    !policy.snapShot &&
    (normalized.startsWith("apps/desktop/src/snapShot/") ||
      normalized.startsWith("native/kde-snap-shot/"))
  ) {
    return true;
  }
  if (
    !policy.wrapped &&
    (normalized.startsWith("apps/mobile/src/features/wrapped/") ||
      normalized.startsWith("apps/web/src/components/wrapped/"))
  ) {
    return true;
  }
  if (!policy.tailscaleServe && normalized.startsWith("packages/tailscale/")) return true;

  for (const [prefix, driver] of HIDDEN_PROVIDER_PREFIXES) {
    if (!drivers.has(driver) && (normalized === prefix || normalized.startsWith(prefix))) {
      return true;
    }
  }
  for (const [prefix, host] of HIDDEN_SOURCE_CONTROL_PREFIXES) {
    if (!hosts.has(host) && normalized.startsWith(prefix)) {
      return true;
    }
  }
  return false;
}

export function filterForkVisibleTests(
  tests: ReadonlyArray<string>,
  skipHidden: boolean,
  options: HiddenTestOptions = {},
): { readonly kept: ReadonlyArray<string>; readonly skipped: ReadonlyArray<string> } {
  if (!skipHidden) return { kept: tests, skipped: [] };
  const kept: Array<string> = [];
  const skipped: Array<string> = [];
  for (const file of tests) {
    if (isHiddenForkTest(file, options)) skipped.push(file);
    else kept.push(file);
  }
  return { kept, skipped };
}
