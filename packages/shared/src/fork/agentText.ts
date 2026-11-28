import { forkPolicy } from "./policy.ts";

/**
 * Passages of upstream agent instructions and tool descriptions that name agent tools a switch
 * removes (`apps/server/src/fork/agentTools.ts`). While the switch is off, each passage is cut
 * whole, or replaced where the sentence also names a kept tool. `agentText.test.ts` fails when an
 * upstream rewrite leaves a passage unmatched.
 */
export const FORK_AGENT_TEXT_CUTS: ReadonlyArray<
  readonly [keyof typeof forkPolicy, string, string?]
> = [
  [
    "pullRequestPages",
    " When pull_request_* tools are listed, use them, not gh or cafe, to read, list, open, edit, review, reply on, close, or merge PRs, and ci_logs and ci_rerun for their checks. pull_request_create links for you.",
  ],
  ["pullRequestPages", "pull requests and guides", "pull requests"],
  [
    "issues",
    "\nIf available, call link_issue for each issue you take on or file, even via CLI; skip issues you only read.",
  ],
  [
    "remoteEnvironments",
    "\n- Another machine: `t3_environment_links` lists linked ones. Pass its `environmentId` and that machine's `threadId` to T3 tools.",
  ],
  [
    "remoteEnvironments",
    '\n- Unlinked ("delegate this to my vps"): `t3_environment_link` with a `hint` from the user\'s words, never a pairing code in chat. No link tools: say to enable Settings → Labs → Linked environments.',
  ],
  ["remoteEnvironments", ", environment links"],
  ["devices", "`device_*`, "],
  ["devices", " device_*,"],
];

/** Upstream agent-facing text without the passages about tools the fork's switches remove. */
export const forkAgentText = (text: string) =>
  FORK_AGENT_TEXT_CUTS.reduce(
    (current, [feature, passage, replacement = ""]) =>
      forkPolicy[feature] ? current : current.replaceAll(passage, replacement),
    text,
  );
