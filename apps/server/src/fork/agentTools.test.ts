import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { vi } from "vite-plus/test";

import { forkRemovedAgentTools } from "./agentTools.ts";
import { injectedInstructions, registeredTools } from "./agentTools.testkit.ts";

vi.mock("@t3tools/shared/fork/policy", async (load) =>
  (await import("@t3tools/shared/fork/testing")).withSwitchesOff(
    await load(),
    "devices",
    "issues",
    "pullRequestPages",
    "remoteEnvironments",
    "workflows",
    "productAnalytics",
  ),
);

// The tools of the switches fixed off above, whatever policy.ts ships.
const REMOVED = [
  "list_issues",
  "read_issue",
  "create_issue",
  "comment_on_issue",
  "set_issue_state",
  "link_issue",
  "unlink_issue",
  "list_thread_issues",
  "write_pull_request_guides",
  "read_pull_request_guide",
  "device_list",
  "device_open",
  "device_screenshot",
  "device_close",
  "t3_environment_links",
  "t3_environment_link",
  "t3_environment_unlink",
  "t3_thread_handoff",
  "t3_thread_import",
  "t3_workflow",
  "t3_feedback",
];

const KEPT = [
  "schedule_task",
  "list_scheduled_tasks",
  "delete_scheduled_task",
  "run_scheduled_task_now",
  "link_pull_request",
  "link_pull_requests",
  "unlink_pull_request",
  "unlink_pull_requests",
  "list_thread_pull_requests",
  "watch_pull_request",
  "unwatch_pull_request",
  "pull_request_read",
  "pull_request_list",
  "pull_request_create",
  "pull_request_update",
  "pull_request_respond",
  "pull_request_review",
  "pull_request_merge",
  "ci_logs",
  "ci_rerun",
  "preview_status",
  "preview_open",
  "preview_snapshot",
  "preview_act",
  "html_preview",
  "html_render",
  "t3_preview_list",
  "delegate_task",
  "task_status",
  "task_cancel",
  "orchestrator_capabilities",
  "request_secret",
  "send_to_user",
  "t3_background_wait",
  "tool_search",
];

const mentions = (text: string, tool: string) => new RegExp(`\\b${tool}\\b`).test(text);

it("removes exactly the tools of the features the fork turns off", () => {
  expect([...forkRemovedAgentTools()].toSorted()).toEqual(REMOVED.toSorted());
});

it.effect("registers none of the removed tools and keeps the rest", () =>
  Effect.gen(function* () {
    const names = (yield* registeredTools).map((tool) => tool.name);
    expect(names.filter((name) => REMOVED.includes(name))).toEqual([]);
    expect(KEPT.filter((name) => !names.includes(name))).toEqual([]);
  }),
);

it.effect("describes no removed tool in tool descriptions or injected instructions", () =>
  Effect.gen(function* () {
    const texts = [
      ...(yield* registeredTools).map((tool) => `${tool.name}: ${tool.description}`),
      ...injectedInstructions(),
    ];
    for (const text of texts) {
      expect(REMOVED.filter((tool) => mentions(text, tool))).toEqual([]);
      expect(text).not.toMatch(/device_\*|environment links|Linked environments/);
    }
  }),
);

it("replaces upstream's worktree bullet once directly after the launch bullet in injected orchestration sections", () => {
  const anchor = "No setup in its prompt.";
  const bulletPrefix = "- Your own worktree:";
  const entriesWithAnchor = injectedInstructions().filter((text) => text.includes(anchor));
  expect(entriesWithAnchor.length).toBeGreaterThan(0);

  for (const text of entriesWithAnchor) {
    expect(text).not.toContain('"Create a new worktree and do X there" moves this thread:');
    const matches = text.match(/- Your own worktree:/g) ?? [];
    expect(matches).toHaveLength(1);
    const lines = text.split("\n");
    const anchorIndex = lines.findIndex((line) => line.includes(anchor));
    expect(anchorIndex).toBeGreaterThanOrEqual(0);
    expect(lines[anchorIndex + 1]?.startsWith(bulletPrefix)).toBe(true);
  }
});

it.effect("rewrites t3_worktree_handoff so it does not tell agents to run git worktree add", () =>
  Effect.gen(function* () {
    const tool = (yield* registeredTools).find((entry) => entry.name === "t3_worktree_handoff");
    expect(tool).toBeDefined();
    expect(tool!.description).not.toContain("Already in a worktree: use `git worktree add`.");
    expect(tool!.description).not.toContain("use `git worktree add`");
    expect(tool!.description).toContain(
      'Fails if already in a worktree; use `delegate_task` with `isolation:"worktree"` instead of `git worktree add`.',
    );
  }),
);
