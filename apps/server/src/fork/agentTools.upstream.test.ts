import { expect, it } from "@effect/vitest";
import { FORK_AGENT_TEXT_CUTS, forkAgentText, forkAppName } from "@t3tools/shared/fork/agentText";
import * as Effect from "effect/Effect";
import { vi } from "vite-plus/test";

import { AttachmentToolkit } from "../mcp/toolkits/attachment/tools.ts";
import { DeviceToolkit } from "../mcp/toolkits/device/tools.ts";
import { EnvironmentToolkit } from "../mcp/toolkits/environment/tools.ts";
import { FeedbackToolkit } from "../mcp/toolkits/feedback/tools.ts";
import { HtmlToolkit } from "../mcp/toolkits/html/tools.ts";
import { IssuesToolkit } from "../mcp/toolkits/issues/tools.ts";
import { MessageToolkit } from "../mcp/toolkits/message/tools.ts";
import { OrchestratorToolkit } from "../mcp/toolkits/orchestrator/tools.ts";
import { PreviewToolkit } from "../mcp/toolkits/preview/tools.ts";
import { PreviewControlsToolkit } from "../mcp/toolkits/previewControls/tools.ts";
import { ProjectToolkit } from "../mcp/toolkits/project/tools.ts";
import { PullRequestsToolkit } from "../mcp/toolkits/pullRequests/tools.ts";
import { ThemeToolkit } from "../mcp/toolkits/theme/tools.ts";
import { ThreadToolkit } from "../mcp/toolkits/thread/tools.ts";
import { ToolSearchToolkit } from "../mcp/toolkits/toolSearch/tools.ts";
import { WorkflowToolkit } from "../mcp/toolkits/workflow/tools.ts";
import { WorktreeToolkit } from "../mcp/toolkits/worktree/tools.ts";
import { forkRemovedAgentTools } from "./agentTools.ts";
import { injectedInstructions, registeredTools } from "./agentTools.testkit.ts";

// Every switch on, as upstream ships.
vi.mock("@t3tools/shared/fork/policy", async (importOriginal) =>
  (await import("@t3tools/shared/fork/testing")).withUpstreamPolicy(await importOriginal()),
);

const toolkits = [
  AttachmentToolkit,
  DeviceToolkit,
  EnvironmentToolkit,
  FeedbackToolkit,
  HtmlToolkit,
  IssuesToolkit,
  MessageToolkit,
  OrchestratorToolkit,
  PreviewToolkit,
  PreviewControlsToolkit,
  ProjectToolkit,
  PullRequestsToolkit,
  ThemeToolkit,
  ThreadToolkit,
  ToolSearchToolkit,
  WorkflowToolkit,
  WorktreeToolkit,
];

it("removes no tool and only renames the app with every switch on", () => {
  expect([...forkRemovedAgentTools()]).toEqual([]);
  for (const text of injectedInstructions()) expect(forkAgentText(text)).toBe(forkAppName(text));
});

it.effect("registers every tool upstream's toolkits define", () =>
  Effect.gen(function* () {
    const names = (yield* registeredTools).map((tool) => tool.name);
    const defined = [...toolkits.flatMap((toolkit) => Object.keys(toolkit.tools)), "tool_call"];
    expect(names.toSorted()).toEqual(defined.toSorted());
  }),
);

// An upstream rewrite that leaves a passage unmatched would otherwise keep the text silently.
// The texts read here are already renamed, so look for each passage renamed too.
it.effect("finds every passage the fork cuts in upstream's text", () =>
  Effect.gen(function* () {
    const texts = [
      ...(yield* registeredTools).map((tool) => tool.description),
      ...injectedInstructions(),
    ];
    for (const [, passage] of FORK_AGENT_TEXT_CUTS) {
      expect(
        texts.some((text) => text.includes(forkAppName(passage))),
        passage,
      ).toBe(true);
    }
  }),
);
