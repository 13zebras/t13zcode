import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Effect from "effect/Effect";
// oxlint-disable-next-line t3code/no-raw-mcp-registration -- it only skips registrations McpHttpServer makes and adds none.
import { McpServer } from "effect/ai";

// Pull request tools that act on the forge rather than feed the pages. Parked with the owner:
// delete their entry below to keep them while the pages stay off.
const FORGE_PULL_REQUEST_TOOLS = [
  "pull_request_read",
  "pull_request_list",
  "pull_request_create",
  "pull_request_update",
  "pull_request_respond",
  "pull_request_review",
  "pull_request_merge",
  "ci_logs",
  "ci_rerun",
];

/**
 * Agent MCP tools of features a switch turns off. Scheduled tasks, the pull request tools that
 * feed the sidebar badge (link, unlink, list and watch), the browser preview and the rest stay.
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
  ["pullRequestPages", FORGE_PULL_REQUEST_TOOLS],
  ["devices", ["device_list", "device_open", "device_screenshot", "device_close"]],
  ["remoteEnvironments", ["t3_environment_links", "t3_environment_link", "t3_environment_unlink"]],
  ["workflows", ["t3_workflow"]],
];

const removedAgentTools: ReadonlySet<string> = new Set(
  SWITCHED_AGENT_TOOLS.flatMap(([feature, tools]) => (forkPolicy[feature] ? [] : tools)),
);

/** The agent tools the fork does not register while their switches are off. */
export const forkRemovedAgentTools = () => removedAgentTools;

/**
 * Runs a tool registration that skips the tools `forkRemovedAgentTools` names. A tool that is
 * never registered is absent from every session's list, `tool_search` and `tool_call`.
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
          // oxlint-disable-next-line t3code/no-raw-mcp-registration -- passes on McpHttpServer's own registration unchanged.
          return removedAgentTools.has(options.tool.name) ? Effect.void : server.addTool(options);
        }),
      }),
    ),
  );
});
