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
    "\nIf available, link_issue each issue you take on or file, even via CLI; skip ones you only read.",
  ],
  [
    "remoteEnvironments",
    "\n- Another machine: `t3_environment_links` lists linked ones. Pass its `environmentId` and that machine's `threadId` to T3 tools. Continuing this thread there: `t3_thread_handoff`, not a delegate.",
  ],
  [
    "remoteEnvironments",
    '\n- Unlinked ("delegate this to my vps"): `t3_environment_link` with a `hint` from the user\'s words, never a pairing code in chat.',
  ],
  [
    "remoteEnvironments",
    " For another machine, pass `target.environmentId` from `t3_environment_links` (with `target.projectId` from `t3_project_list` using that `environmentId`), or link a missing one with `t3_environment_link`.",
  ],
  ["remoteEnvironments", ", environment links"],
  ["devices", "`device_*`, "],
  ["devices", " device_*,"],
];

// Agents echo the name they are given, and "T3" means only Upstream T3 Code, so it
// must not name this app. Tool names (`t3_*`), headers (`T3-*`) and env vars (`T3_*`) stay.
const UPSTREAM_APP_NAME = /\bT3 Code\b/g;
const UPSTREAM_SHORT_NAME = /\bT3\b(?![-_]| Connect)/g;

const WORKTREE_ANCHOR = '"Create a new worktree and do X there" moves this thread:';
const WORKTREE_BULLET =
  "- Your own worktree: `t3_worktree_handoff` moves this thread into a worktree that t13z Code sets up and tracks, not `git worktree add`. Only run `git worktree add` if already in a worktree or for a temporary extra checkout (for read-only inspection, use `git show` or `git diff`); remove any worktree you create with `~/.local/bin/git-wtrm <path>` when done.";

const WORKTREE_REPORT_SECTION =
  "### Finishing work in a worktree\n\nIn a worktree thread, the user runs things from your worktree. Once the work is done, your final reply always ends with this block, holding the worktree's absolute path:\n\n```bash\ncd /absolute/path/to/worktree\n```";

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

/** Upstream orchestration sections after fork text cuts/renames, plus the worktree bullet and the worktree report section. */
export const forkOrchestrationSections = (
  sections: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  let inserted = false;
  const withBullet = sections.map(forkAgentText).map((section) => {
    if (inserted || !section.includes(WORKTREE_ANCHOR)) return section;
    const lines = section.split("\n");
    const anchorIndex = lines.findIndex((line) => line.includes(WORKTREE_ANCHOR));
    if (anchorIndex === -1) return section;
    inserted = true;
    return [...lines.slice(0, anchorIndex), WORKTREE_BULLET, ...lines.slice(anchorIndex + 1)].join(
      "\n",
    );
  });
  return [...withBullet, WORKTREE_REPORT_SECTION];
};
