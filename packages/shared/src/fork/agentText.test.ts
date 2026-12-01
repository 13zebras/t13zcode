import { describe, expect, it } from "vite-plus/test";

import { forkAppName } from "./agentText.ts";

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
