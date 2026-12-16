import type * as ForkPolicy from "./policy.ts";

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
 * The named switches off and the rest as shipped, for tests of what a switch does while off. They
 * must not read the shipped value: flipping a switch in policy.ts may not break a test.
 * `vi.mock("@t3tools/shared/fork/policy", async (load) =>
 * (await import("@t3tools/shared/fork/testing")).withSwitchesOff(await load(), "voice"))`.
 */
export function withSwitchesOff(
  policyModule: unknown,
  ...names: ReadonlyArray<keyof typeof ForkPolicy.forkPolicy>
) {
  const original = policyModule as typeof ForkPolicy;
  return {
    ...original,
    forkPolicy: {
      ...original.forkPolicy,
      ...Object.fromEntries(names.map((name) => [name, false])),
    },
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
 * Runtime instructions without the fork-name note, for upstream replay tests that compare the whole
 * prompt. Use it beside `withUpstreamAgentText`:
 * `vi.mock("@t3tools/provider-core/server/runtimeInstructions", async (load) =>
 * (await import("@t3tools/shared/fork/testing")).withoutForkNameNote(await load()))`.
 */
export function withoutForkNameNote(runtimeInstructionsModule: unknown) {
  const { buildRuntimeInstructions } = runtimeInstructionsModule as {
    readonly buildRuntimeInstructions: (runtime: unknown) => string;
  };
  return {
    ...(runtimeInstructionsModule as object),
    buildRuntimeInstructions: (runtime: unknown) =>
      buildRuntimeInstructions(runtime).replace(
        / [^.<>]+ is a personal fork [\s\S]*(?=<\/runtime_info>)/,
        "",
      ),
  };
}
