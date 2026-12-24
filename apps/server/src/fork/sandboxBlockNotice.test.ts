import {
  NodeId,
  ProviderThreadId,
  ProviderTurnId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

import { detectSandboxBlockedTools, sandboxBlockNoticesForTurnItem } from "./sandboxBlockNotice.ts";

const now = DateTime.makeUnsafe("2026-12-16T21:00:00.000Z");

function makeCommandItem(
  overrides: Partial<Extract<OrchestrationV2TurnItem, { readonly type: "command_execution" }>>,
): Extract<OrchestrationV2TurnItem, { readonly type: "command_execution" }> {
  return {
    id: TurnItemId.make("item-1"),
    threadId: ThreadId.make("thread-1"),
    runId: RunId.make("run-1"),
    nodeId: NodeId.make("node-1"),
    providerThreadId: ProviderThreadId.make("pt-1"),
    providerTurnId: ProviderTurnId.make("turn-1"),
    nativeItemRef: null,
    parentItemId: null,
    ordinal: 1,
    type: "command_execution",
    status: "completed",
    title: "Run command",
    input: "node -v",
    output: "",
    exitCode: 127,
    startedAt: now,
    completedAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe("detectSandboxBlockedTools", () => {
  it("detects node sandbox blocks from mise/zsh/vitest outputs", () => {
    expect(
      detectSandboxBlockedTools(
        makeCommandItem({
          input: "node -v",
          output: "zsh:1: operation not permitted: node\n",
          exitCode: 127,
        }),
      ),
    ).toEqual(["node"]);

    expect(
      detectSandboxBlockedTools(
        makeCommandItem({
          input: "node -v",
          output: "zsh:1: operation not permitted\n",
          exitCode: 126,
        }),
      ),
    ).toEqual(["node"]);

    expect(
      detectSandboxBlockedTools(
        makeCommandItem({
          input: "pnpm run test src/dialogue.test.ts",
          output: "node_modules/.bin/vitest: line 98: exec: node: not found\n",
          exitCode: 127,
        }),
      ),
    ).toEqual(["node"]);

    for (const [input, output] of [
      ["pnpm test", "zsh:1: operation not permitted: pnpm\n"],
      ["pnpm test", "zsh:1: operation not permitted: pnpm\r\nnext line\r\n"],
      [
        "node -v",
        "zsh:1: permission denied: /Users/tom/.local/share/mise/installs/node/26.14.0/bin/node\n",
      ],
    ] as const) {
      expect(detectSandboxBlockedTools(makeCommandItem({ input, output }))).toEqual(["node"]);
    }
  });

  it("detects blocks in completed commands that report failure only in their output", () => {
    expect(
      detectSandboxBlockedTools(
        makeCommandItem({
          input: "node -v",
          output: "Command exited with code 127\nzsh:1: operation not permitted: node\n",
          exitCode: undefined,
        }),
      ),
    ).toEqual(["node"]);
  });

  it("detects git sandbox blocks in worktrees and external checkouts", () => {
    expect(
      detectSandboxBlockedTools(
        makeCommandItem({
          input: "git log -1",
          output: "fatal: not a git repository: (null)\n",
          exitCode: 128,
        }),
      ),
    ).toEqual(["git"]);

    expect(
      detectSandboxBlockedTools(
        makeCommandItem({
          input: "git -C /Users/tom/.t13z/worktrees/app/1 log -1",
          output:
            "fatal: cannot change to '/Users/tom/.t13z/worktrees/app/1': Operation not permitted\n",
          exitCode: 128,
        }),
      ),
    ).toEqual(["git"]);
  });

  it("attributes a named zsh block only to the blocked tool", () => {
    for (const [input, output, expected] of [
      ["git status && pnpm test", "zsh:1: operation not permitted: pnpm\n", ["node"]],
      ["pnpm build && git status", "zsh:1: operation not permitted: git\n", ["git"]],
      ["git rev-parse HEAD && cargo test", "zsh:1: operation not permitted: cargo\n", []],
      ["git status > /outside/out.txt", "zsh:1: operation not permitted: /outside/out.txt\n", []],
      ["./scripts/node-check.sh", "zsh:1: permission denied: ./scripts/node-check.sh\n", []],
      ["git commit -m x", "zsh:1: permission denied: ./git-hooks/pre-commit\n", []],
      ["node -v && /app/node/bin/foo", "zsh:1: permission denied: /app/node/bin/foo\n", []],
      ["git lfs pull", "zsh:1: permission denied: /usr/local/bin/git-lfs\n", []],
      [
        "python3 run.py",
        "PermissionError: [Errno 13] Permission denied: '/app/node/config.json'\n",
        [],
      ],
      ["git push", "remote: Permission denied: git push is disabled for this branch\n", []],
      ["npm publish", "Error: Permission denied: npm token lacks publish scope\n", []],
      ["npm publish", "Error: Permission denied:\nnpm error code EACCES\n", []],
      ["./deploy.sh", "Error: Operation not permitted:\ngit exited with code 128\n", []],
      ["./deploy.sh", "sh: permission denied: git push is disabled\n", []],
      ["./deploy.sh", "zsh:1: permission denied:\nnpm\n", []],
    ] as const) {
      expect(detectSandboxBlockedTools(makeCommandItem({ input, output }))).toEqual(expected);
    }
  });

  it("ignores successful commands and ordinary Node test EPERM failures", () => {
    expect(
      detectSandboxBlockedTools(
        makeCommandItem({
          input: "node -v",
          output: "v26.14.0\n",
          exitCode: 0,
        }),
      ),
    ).toEqual([]);

    expect(
      detectSandboxBlockedTools(
        makeCommandItem({
          input: "pnpm run test",
          output: "Error: EPERM: operation not permitted, rename '/tmp/a' -> '/tmp/b'\n",
          exitCode: 1,
        }),
      ),
    ).toEqual([]);

    expect(
      detectSandboxBlockedTools(
        makeCommandItem({
          input: "git status",
          output: "fatal: not a git repository (or any of the parent directories): .git\n",
          exitCode: 128,
        }),
      ),
    ).toEqual([]);
  });
});

describe("sandboxBlockNoticesForTurnItem", () => {
  it.effect("emits a warning notice once per (runId, tool) and deduplicates repeats", () =>
    Effect.gen(function* () {
      const seen = new Set<string>();
      const deriveSignalId = ({
        runId,
        signal,
      }: {
        readonly runId: RunId;
        readonly signal: string;
      }) => TurnItemId.make(`${runId}:${signal}`);
      const hasTurnItem = (itemId: TurnItemId) => Effect.succeed(seen.has(itemId));

      const first = yield* sandboxBlockNoticesForTurnItem({
        turnItem: makeCommandItem({
          input: "pnpm run check:ci",
          output: "node_modules/.bin/vitest: line 98: exec: node: not found\n",
          exitCode: 127,
        }),
        deriveSignalId,
        hasTurnItem,
      });

      expect(first).toHaveLength(1);
      expect(first[0]?.type).toBe("system_notice");
      expect(first[0]?.level).toBe("warning");
      expect(first[0]?.title).toBe("Sandbox blocked node");
      expect(first[0]?.message).toContain("pnpm run check:ci");

      seen.add(first[0]!.id);
      const duplicate = yield* sandboxBlockNoticesForTurnItem({
        turnItem: makeCommandItem({
          input: "node -v",
          output: "zsh:1: operation not permitted: node\n",
          exitCode: 127,
        }),
        deriveSignalId,
        hasTurnItem,
      });
      expect(duplicate).toEqual([]);
    }),
  );
});
