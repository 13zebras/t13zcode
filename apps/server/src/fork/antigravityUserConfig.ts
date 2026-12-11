import { forkPolicy } from "@t3tools/shared/fork/policy";

/**
 * Extra `~/.gemini` directories the fork links into Antigravity's private profile alongside
 * upstream's skill directories.
 */
export const antigravityUserConfigDirectories: ReadonlyArray<ReadonlyArray<string>> = [
  ["config", "plugins"],
];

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

const LINE_BREAKING = /[\p{Cc}\p{Zl}\p{Zp}]/gu;

function sanitizeServerName(name: string): string {
  return name
    .replaceAll(LINE_BREAKING, " ")
    .replaceAll(/[<>`]/g, "")
    .replaceAll(/\s+/g, " ")
    .trim();
}

/**
 * `agy acp` kills session MCP preloads that take longer than 5s during `session/new`, so a slow
 * configured server can be missing from `<mcp_servers>` on turn 1 and finish connecting later.
 * Naming the session's non-t3 MCP servers in `systemPrompt.append` lets the model check
 * `<appDataDir>/mcp/<serverName>/` and retry once via `call_mcp_tool`.
 */
export function antigravitySessionSystemPromptAppend(
  base: string,
  input: {
    readonly mcpServers?: ReadonlyArray<object> | undefined;
    readonly httpMcpServers?: ReadonlyArray<object> | undefined;
    readonly acpMcpServers?: ReadonlyArray<object> | undefined;
  },
): string {
  const seen = new Set<string>();
  const names: Array<string> = [];
  for (const server of [
    ...(input.httpMcpServers ?? []),
    ...(input.mcpServers ?? []),
    ...(input.acpMcpServers ?? []),
  ]) {
    if (!("name" in server) || typeof server.name !== "string") continue;
    const clean = sanitizeServerName(server.name);
    if (!clean || clean === "t3-code" || seen.has(clean)) continue;
    seen.add(clean);
    names.push(clean);
  }
  if (names.length === 0) return base;
  return [
    base,
    `<configured_mcp_servers>`,
    `Configured MCP servers for this session: ${names.join(", ")}.`,
    `Slow MCP servers may still be starting when \`<mcp_servers>\` is generated and can appear after the first turn starts. If one of these servers is missing from \`<mcp_servers>\`, check \`<appDataDir>/mcp/<serverName>/\` (read \`instructions.md\` or \`<toolName>.json\`) and invoke it with \`call_mcp_tool\`. If it is not ready yet or a first call fails while starting, try again once.`,
    `</configured_mcp_servers>`,
  ].join("\n");
}
