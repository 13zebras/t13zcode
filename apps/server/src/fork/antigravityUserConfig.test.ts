import { expect, it } from "vite-plus/test";
import { forkPolicy } from "@t3tools/shared/fork/policy";

import { antigravityUserConfigFilesFor } from "./antigravityUserConfig.ts";

const files = [["AGENTS.md"], ["config", "skills.json"], ["config", "mcp_config.json"]] as const;

it("leaves out the MCP config unless antigravityUserMcpConfig is on", () => {
  expect(forkPolicy.antigravityUserMcpConfig).toBe(false);
  expect(antigravityUserConfigFilesFor(files)).toEqual([["AGENTS.md"], ["config", "skills.json"]]);
  expect(antigravityUserConfigFilesFor(files, false)).toHaveLength(2);
  expect(antigravityUserConfigFilesFor(files, true)).toEqual(files);
});
