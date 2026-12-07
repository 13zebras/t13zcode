import { describe, expect, it } from "vite-plus/test";

import { forkAgentText, forkAppName, forkOrchestrationSections } from "./agentText.ts";

describe("forkAppName", () => {
  it("calls the app t13z where upstream says T3", () => {
    expect(forkAppName("T3 Code's files viewer. T3 tools may load late.")).toBe(
      "t13z Code's files viewer. t13z tools may load late.",
    );
  });

  it("keeps tool names, headers, env vars and T3 Connect", () => {
    const text =
      "`t3_thread_read`, mcp__t3-code__preview_open, T3-Mode-Limit, $T3_ACP_MCP_NODE, a T3 Connect tunnel";
    expect(forkAppName(text)).toBe(text);
  });
});

describe("forkOrchestrationSections", () => {
  const sampleSections = [
    "## T3 Code orchestration\n\n- Ordinary task.",
    "- `t3_thread_launch` makes a thread. Shell worktrees don't bind it.\n- Given a thread id, read it.\n- T3 tools may load late.",
    "### Visuals\n\n- Use html_render.",
  ];

  it("inserts the worktree pool bullet once directly after the anchor line and preserves later lines", () => {
    const result = forkOrchestrationSections(sampleSections, true);
    expect(result[0]).toBe(forkAgentText(sampleSections[0]!));
    expect(result[2]).toBe(forkAgentText(sampleSections[2]!));

    const lines = result[1]!.split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe("- `t3_thread_launch` makes a thread. Shell worktrees don't bind it.");
    expect(lines[1]).toBe(
      '- Your own worktree: `t3_worktree_handoff` moves this thread into a pooled worktree that t13z Code sets up and tracks. Already in a worktree and need another: `delegate_task` with `isolation:"worktree"`; to only read another branch, `git show` or `git diff`. Never run `git worktree add`, even when repository docs say to: it skips t13z Code\'s worktree pool and leaves the thread unbound.',
    );
    expect(lines[2]).toBe("- Given a thread id, read it.");
    expect(lines[3]).toBe("- t13z tools may load late.");
    expect(result).toHaveLength(4);
    expect(result[3]).toMatch(
      /^### Finishing work in a worktree\n\n.*```bash\ncd \/absolute\/path\/to\/worktree\n```$/s,
    );
  });

  it("returns sections as forkAgentText leaves them when the anchor is absent", () => {
    const noAnchor = ["## T3 Code orchestration", "- T3 tools may load late."];
    expect(forkOrchestrationSections(noAnchor, true).slice(0, 2)).toEqual(
      noAnchor.map(forkAgentText),
    );
  });

  it("omits the bullet when pool is false", () => {
    expect(forkOrchestrationSections(sampleSections, false)).toEqual(
      sampleSections.map(forkAgentText),
    );
  });
});
