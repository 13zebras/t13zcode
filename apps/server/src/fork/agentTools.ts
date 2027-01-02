import { forkAppName } from "@t3tools/shared/fork/agentText";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Effect from "effect/Effect";
import * as McpSchema from "effect/ai/McpSchema";
// oxlint-disable-next-line t3code/no-raw-mcp-registration -- it only skips registrations McpHttpServer makes and adds none.
import * as McpServer from "effect/ai/McpServer";

/**
 * Agent MCP tools of features a switch turns off. Scheduled tasks, every pull request and CI tool
 * except the review guides (the owner kept them), the browser preview and the rest stay.
 */
const SWITCHED_AGENT_TOOLS: ReadonlyArray<
  readonly [keyof typeof forkPolicy, ReadonlyArray<string>]
> = [
  [
    "issues",
    [
      "list_issues",
      "read_issue",
      "create_issue",
      "comment_on_issue",
      "set_issue_state",
      "link_issue",
      "unlink_issue",
      "list_thread_issues",
    ],
  ],
  ["pullRequestPages", ["write_pull_request_guides", "read_pull_request_guide"]],
  ["devices", ["device_list", "device_open", "device_screenshot", "device_close"]],
  [
    "remoteEnvironments",
    [
      "t3_environment_links",
      "t3_environment_link",
      "t3_environment_unlink",
      "t3_thread_handoff",
      "t3_thread_import",
      "t3_thread_delegation_claims",
      "t3_thread_captain_claim",
    ],
  ],
  ["workflows", ["t3_workflow"]],
  ["productAnalytics", ["t3_feedback"]],
];

const removedAgentTools: ReadonlySet<string> = new Set(
  SWITCHED_AGENT_TOOLS.flatMap(([feature, tools]) => (forkPolicy[feature] ? [] : tools)),
);

const WORKTREE_HANDOFF_UPSTREAM_SENTENCE = "Already in a worktree: use `git worktree add`.";
const WORKTREE_HANDOFF_FORK_SENTENCE =
  "Already in a worktree: use `git worktree add` and remove it with `~/.local/bin/git-wtrm <path>` when done.";

const forkToolDescription = (name: string, description: string) => {
  const renamed = forkAppName(description);
  return name === "t3_worktree_handoff"
    ? renamed.replaceAll(WORKTREE_HANDOFF_UPSTREAM_SENTENCE, WORKTREE_HANDOFF_FORK_SENTENCE)
    : renamed;
};

/** A tool whose description and argument descriptions call the app by the fork's name. */
const withForkAppName = (tool: McpSchema.Tool) =>
  new McpSchema.Tool({
    ...tool,
    description:
      tool.description === undefined ? undefined : forkToolDescription(tool.name, tool.description),
    inputSchema: JSON.parse(forkAppName(JSON.stringify(tool.inputSchema))),
  });

/** The agent tools the fork does not register while their switches are off. */
export const forkRemovedAgentTools = () => removedAgentTools;

/**
 * Runs a tool registration that skips the tools `forkRemovedAgentTools` names and renames the app
 * in the rest. A tool that is never registered is absent from every session's list, `tool_search`
 * and `tool_call`.
 */
export const withForkAgentTools = Effect.fn("withForkAgentTools")(function* <A, E, R>(
  registration: Effect.Effect<A, E, R>,
) {
  const server = yield* McpServer.McpServer;
  return yield* registration.pipe(
    Effect.provideService(
      McpServer.McpServer,
      McpServer.McpServer.of({
        ...server,
        addTool: Effect.fn("McpServer.addTool")(function (options) {
          return removedAgentTools.has(options.tool.name)
            ? Effect.void
            : // oxlint-disable-next-line t3code/no-raw-mcp-registration -- passes on McpHttpServer's own registration with only the app renamed.
              server.addTool({ ...options, tool: withForkAppName(options.tool) });
        }),
      }),
    ),
  );
});
