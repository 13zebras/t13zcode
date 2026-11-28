/** Upstream's providers and source-control hosts, which a fork list leaves out in part. */
const UPSTREAM_PROVIDER_DRIVERS = [
  "codex",
  "claudeAgent",
  "cursor",
  "grok",
  "fx",
  "opencode",
  "antigravity",
  "kiro",
  "pi",
  "muse",
  "acpRegistry",
];
const UPSTREAM_SOURCE_CONTROL_HOSTS = [
  "github",
  "cursor-origin",
  "gitlab",
  "gitcafe",
  "tanstack-source",
  "forgejo",
  "bitbucket",
  "azure-devops",
];

/**
 * Every switch on and every provider and host listed, which is upstream's behaviour, for upstream
 * tests of features the fork turns off: `vi.mock("@t3tools/shared/fork/policy", async (load) =>
 * (await import("@t3tools/shared/fork/testing")).withUpstreamPolicy(await load()))`.
 */
export function withUpstreamPolicy(policyModule: unknown) {
  const { forkPolicy } = policyModule as { readonly forkPolicy: object };
  return {
    ...(policyModule as object),
    forkPolicy: Object.fromEntries(Object.keys(forkPolicy).map((key) => [key, true])),
    forkProviderDrivers: UPSTREAM_PROVIDER_DRIVERS,
    forkSourceControlHosts: UPSTREAM_SOURCE_CONTROL_HOSTS,
  };
}
