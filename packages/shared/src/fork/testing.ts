/**
 * Every switch on, which is upstream's behaviour, for upstream tests of features the fork turns
 * off: `vi.mock("@t3tools/shared/fork/policy", async (load) =>
 * (await import("@t3tools/shared/fork/testing")).withUpstreamPolicy(await load()))`.
 */
export function withUpstreamPolicy(policyModule: unknown) {
  const { forkPolicy } = policyModule as { readonly forkPolicy: object };
  return {
    ...(policyModule as object),
    forkPolicy: Object.fromEntries(Object.keys(forkPolicy).map((key) => [key, true])),
  };
}
