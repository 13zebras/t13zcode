import { forkIdentity } from "./identity.ts";
import { forkPolicy } from "./policy.ts";

/**
 * Passages of upstream agent text naming tools a switch removes (`apps/server/src/fork/agentTools.ts`).
 * While the switch is off each is cut whole, or replaced where it also names a kept tool.
 * `apps/server/src/fork/agentTools.upstream.test.ts` fails when an upstream rewrite leaves one unmatched.
 */
export const FORK_AGENT_TEXT_CUTS: ReadonlyArray<
  readonly [keyof typeof forkPolicy, string, string?]
> = [
  ["pullRequestPages", "pull requests and guides", "pull requests"],
  [
    "issues",
    "\nIf available, call link_issue for each issue you take on or file, even via CLI; skip issues you only read.",
  ],
  [
    "remoteEnvironments",
    "\n- Another machine: `t3_environment_links` lists linked ones. Pass its `environmentId` and that machine's `threadId` to T3 tools. Continuing this thread there: `t3_thread_handoff`, not a delegate.",
  ],
  [
    "remoteEnvironments",
    '\n- Unlinked ("delegate this to my vps"): `t3_environment_link` with a `hint` from the user\'s words, never a pairing code in chat. No link tools: say to enable Settings → Labs → Linked environments.',
  ],
  ["remoteEnvironments", ", environment links"],
  ["devices", "`device_*`, "],
  ["devices", " device_*,"],
];

// Agents echo the name they are given, and "T3" means only Upstream T3 Code, so it
// must not name this app. Tool names (`t3_*`), headers (`T3-*`) and env vars (`T3_*`) stay.
const UPSTREAM_APP_NAME = /\bT3 Code\b/g;
const UPSTREAM_SHORT_NAME = /\bT3\b(?![-_]| Connect)/g;

/** The fork's name in agent text. */
export const FORK_AGENT_APP_NAME = forkIdentity.appName;
/** The only name agents use for the app this one forks. */
export const UPSTREAM_AGENT_APP_NAME = "Upstream T3 Code";

/** Upstream agent-facing text calling the app by the fork's name. */
export const forkAppName = (text: string) =>
  text.replaceAll(UPSTREAM_APP_NAME, FORK_AGENT_APP_NAME).replaceAll(UPSTREAM_SHORT_NAME, "t13z");

/** Upstream agent-facing text without the passages about tools the fork's switches remove. */
export const forkAgentText = (text: string) =>
  forkAppName(
    FORK_AGENT_TEXT_CUTS.reduce(
      (current, [feature, passage, replacement = ""]) =>
        forkPolicy[feature] ? current : current.replaceAll(passage, replacement),
      text,
    ),
  );
