/**
 * A list that admits every name, as upstream filters no provider or host. Readers ask it with
 * `includes`, which is always true; it has no entries to iterate.
 */
const everyName: ReadonlyArray<string> = Object.assign([], { includes: () => true });

/**
 * Every switch on and every provider and host admitted, made-up ones too, which is upstream's
 * behaviour, for upstream tests of features the fork turns off:
 * `vi.mock("@t3tools/shared/fork/policy", async (load) =>
 * (await import("@t3tools/shared/fork/testing")).withUpstreamPolicy(await load()))`.
 */
export function withUpstreamPolicy(policyModule: unknown) {
  const { forkPolicy } = policyModule as { readonly forkPolicy: object };
  return {
    ...(policyModule as object),
    forkPolicy: Object.fromEntries(Object.keys(forkPolicy).map((key) => [key, true])),
    forkProviderDrivers: everyName,
    forkSourceControlHosts: everyName,
  };
}

/**
 * Agent text as upstream writes it, neither renamed nor cut, for upstream tests that read the
 * instructions an adapter sends:
 * `vi.mock("@t3tools/shared/fork/agentText", async (load) =>
 * (await import("@t3tools/shared/fork/testing")).withUpstreamAgentText(await load()))`.
 */
export function withUpstreamAgentText(agentTextModule: unknown) {
  const asWritten = (text: string) => text;
  const sectionsAsWritten = (sections: ReadonlyArray<string>) => sections;
  return {
    ...(agentTextModule as object),
    forkAppName: asWritten,
    forkAgentText: asWritten,
    forkOrchestrationSections: sectionsAsWritten,
  };
}

/**
 * The fork's switches with the worktree pool off, for upstream tests of worktree creation and
 * removal, which expect a one-off folder per worktree:
 * `vi.mock("@t3tools/shared/fork/policy", async (load) =>
 * (await import("@t3tools/shared/fork/testing")).withoutWorktreePool(await load()))`.
 */
export function withoutWorktreePool(policyModule: unknown) {
  const { forkPolicy } = policyModule as { readonly forkPolicy: object };
  return { ...(policyModule as object), forkPolicy: { ...forkPolicy, worktreePool: false } };
}
