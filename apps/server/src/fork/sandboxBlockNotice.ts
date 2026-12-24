import type { RunId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { commandIndicatesFailure } from "@t3tools/shared/toolOutput";

export type SandboxBlockedTool = "node" | "git";

const NODE_COMMAND_PATTERN =
  /(?:^|[;&|(\n]\s*)(?:(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^\s;&|]+)\s+)*)(?:env\s+)?(?:[^\s;&|]*\/)?(?:node|pnpm|npm|npx|vitest|oxlint|oxfmt|vp|tsx|tsc)\b/;
const GIT_COMMAND_PATTERN =
  /(?:^|[;&|(\n]\s*)(?:(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"]*"|'[^']*'|[^\s;&|]+)\s+)*)(?:env\s+)?(?:[^\s;&|]*\/)?git\b/;

const NODE_EXPLICIT_BLOCK_PATTERNS: ReadonlyArray<RegExp> = [
  // zsh names the blocked binary: `zsh:1: operation not permitted: pnpm`.
  /\b(?:zsh|bash|sh):[^\n]*?(?:operation not permitted|permission denied):[ \t]*(?:[^\s\n]*[\\/])?(?:node|pnpm|npm|npx|vitest|oxlint|oxfmt|vp|tsx|tsc)(?:\.exe)?[ \t]*\r?$/im,
  /\b(?:[^\s\n]*\/)?node:\s*(?:operation not permitted|permission denied)\b/i,
  /\bexec:\s*node:\s*(?:not found|permission denied|operation not permitted)\b/i,
  /\benv:\s*node:\s*(?:permission denied|operation not permitted)\b/i,
  /mise\/installs\/node\/[^\n]*operation not permitted/i,
];

const SHELL_OPERATION_NOT_PERMITTED = /\b(?:zsh|bash|sh):[^\n]*operation not permitted\s*$/im;

const GIT_EXPLICIT_BLOCK_PATTERNS: ReadonlyArray<RegExp> = [
  /fatal:\s*not a git repository:\s*\(null\)/i,
  /\b(?:zsh|bash|sh):[^\n]*?(?:operation not permitted|permission denied):[ \t]*(?:[^\s\n]*[\\/])?git(?:\.exe)?[ \t]*\r?$/im,
  /\b(?:[^\s\n]*\/)?git:\s*(?:operation not permitted|permission denied)\b/i,
];

const GIT_COMMAND_BLOCK_PATTERNS: ReadonlyArray<RegExp> = [
  /fatal:[^\n]*operation not permitted/i,
  /error:[^\n]*operation not permitted/i,
  SHELL_OPERATION_NOT_PERMITTED,
];

const MAX_COMMAND_PREVIEW = 120;

function commandPreview(input: string): string {
  const singleLine = input.replace(/\s+/g, " ").trim();
  if (singleLine.length <= MAX_COMMAND_PREVIEW) return singleLine;
  return `${singleLine.slice(0, MAX_COMMAND_PREVIEW - 1)}…`;
}

/**
 * Detects when a failed `command_execution` turn item was blocked by an OS terminal sandbox from
 * running `node` or `git`. Returns which tools were blocked so t13z Code can warn the user directly.
 */
export function detectSandboxBlockedTools(
  turnItem: OrchestrationV2TurnItem,
): ReadonlyArray<SandboxBlockedTool> {
  if (turnItem.type !== "command_execution") return [];
  if (turnItem.status !== "completed" && turnItem.status !== "failed") return [];
  const failed = turnItem.status === "failed" || commandIndicatesFailure(turnItem);
  if (!failed) return [];
  const output = turnItem.output;
  if (typeof output !== "string" || output.length === 0) return [];

  const blocked: Array<SandboxBlockedTool> = [];
  const invokesNode = NODE_COMMAND_PATTERN.test(turnItem.input);
  const invokesGit = GIT_COMMAND_PATTERN.test(turnItem.input);

  if (
    NODE_EXPLICIT_BLOCK_PATTERNS.some((pattern) => pattern.test(output)) ||
    (invokesNode && SHELL_OPERATION_NOT_PERMITTED.test(output))
  ) {
    blocked.push("node");
  }

  if (
    GIT_EXPLICIT_BLOCK_PATTERNS.some((pattern) => pattern.test(output)) ||
    (invokesGit && GIT_COMMAND_BLOCK_PATTERNS.some((pattern) => pattern.test(output)))
  ) {
    blocked.push("git");
  }

  return blocked;
}

function buildSandboxBlockNoticeTurnItem(input: {
  readonly id: TurnItemId;
  readonly source: Extract<OrchestrationV2TurnItem, { readonly type: "command_execution" }>;
  readonly tool: SandboxBlockedTool;
  readonly now: DateTime.Utc;
}): Extract<OrchestrationV2TurnItem, { readonly type: "system_notice" }> {
  const preview = commandPreview(input.source.input);
  const title = input.tool === "node" ? "Sandbox blocked node" : "Sandbox blocked git";
  const detail =
    input.tool === "node"
      ? `The provider's sandbox blocked \`node\` while running \`${preview}\`. Tests, linting, and builds that depend on Node cannot run in this session's sandbox.`
      : `The provider's sandbox blocked \`git\` while running \`${preview}\`. Git metadata or checkouts outside the workspace could not be accessed in this session's sandbox.`;
  return {
    id: input.id,
    threadId: input.source.threadId,
    runId: input.source.runId,
    nodeId: input.source.nodeId,
    providerThreadId: input.source.providerThreadId,
    providerTurnId: input.source.providerTurnId,
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 0,
    type: "system_notice",
    status: "completed",
    level: "warning",
    title,
    message: detail,
    startedAt: input.now,
    completedAt: input.now,
    updatedAt: input.now,
  };
}

/**
 * Returns zero, one, or two `system_notice` turn items when a provider's command execution fails
 * because the sandbox blocked `node` or `git`, deduplicated per `(runId, tool)` via the projection store.
 */
export const sandboxBlockNoticesForTurnItem = Effect.fn(
  "sandboxBlockNotice.sandboxBlockNoticesForTurnItem",
)(function* (input: {
  readonly turnItem: OrchestrationV2TurnItem;
  readonly deriveSignalId: (input: {
    readonly runId: RunId;
    readonly signal: string;
  }) => TurnItemId;
  readonly hasTurnItem: (itemId: TurnItemId) => Effect.Effect<boolean>;
}): Effect.fn.Return<
  ReadonlyArray<Extract<OrchestrationV2TurnItem, { readonly type: "system_notice" }>>
> {
  const blocked = detectSandboxBlockedTools(input.turnItem);
  if (
    blocked.length === 0 ||
    input.turnItem.type !== "command_execution" ||
    input.turnItem.runId === null
  ) {
    return [];
  }
  const runId = input.turnItem.runId;
  const now = yield* DateTime.now;
  const notices: Array<Extract<OrchestrationV2TurnItem, { readonly type: "system_notice" }>> = [];
  for (const tool of blocked) {
    const id = input.deriveSignalId({
      runId,
      signal: `sandbox-blocked-${tool}`,
    });
    if (yield* input.hasTurnItem(id)) continue;
    notices.push(
      buildSandboxBlockNoticeTurnItem({
        id,
        source: input.turnItem,
        tool,
        now,
      }),
    );
  }
  return notices;
});
