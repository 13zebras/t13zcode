import { forkPolicy } from "@t3tools/shared/fork/policy";

/**
 * The files of the user's real `~/.gemini` that Antigravity's private profile links in. Upstream
 * also links `config/mcp_config.json`. With `forkPolicy.antigravityUserMcpConfig` off, it is left
 * out: any server in that file switches off Antigravity text generation (titles, commit
 * messages), and the fork gives agents MCP servers through t13z Code's `mcpServers` setting.
 */
export const antigravityUserConfigFilesFor = <T extends ReadonlyArray<ReadonlyArray<string>>>(
  files: T,
  link = forkPolicy.antigravityUserMcpConfig,
): T =>
  (link
    ? files
    : files.filter((segments) => segments.at(-1) !== "mcp_config.json")) as unknown as T;
