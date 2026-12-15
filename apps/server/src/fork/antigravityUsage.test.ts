import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as HostProcess from "@t3tools/shared/HostProcess";

import { makeAntigravityUsageProbe } from "./antigravityUsage.ts";

const USAGE_OUTPUT = JSON.stringify({
  status: "SUCCESS",
  command: {
    name: "usage",
    data: {
      groups: [
        {
          name: "Gemini Models",
          buckets: [
            {
              id: "gemini-5h",
              window: "5h",
              remaining_fraction: 0.25,
              reset_time: "2026-12-02T20:37:12Z",
            },
          ],
        },
      ],
    },
  },
});

const probeWith = Effect.fn("probeWith")(function* (input: {
  readonly script: string;
  readonly version?: string | null;
  readonly authMethod?: "oauth-personal" | "gemini-api-key";
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-fork-agy-usage-" });
  const home = path.join(root, "home");
  yield* fs.makeDirectory(home);
  const executablePath = path.join(root, "agy");
  yield* fs.writeFileString(executablePath, `#!/bin/sh\n${input.script}\n`);
  yield* fs.chmod(executablePath, 0o755);
  const usage = yield* makeAntigravityUsageProbe({
    profileDirectory: path.join(root, "profile"),
    authMethod: input.authMethod ?? "oauth-personal",
    environment: { PATH: "/usr/bin:/bin", HOME: home },
    executable: Effect.succeed({
      executablePath,
      version: input.version === undefined ? "1.5.22" : input.version,
    }),
  });
  return { limits: yield* usage.probe, home };
});

// The fake agy is a POSIX shell script.
describe("fork Antigravity usage limits", () => {
  it.layer(NodeServices.layer)((it) => {
    it.effect(
      "runs plain `agy usage --json` with the owner's own home, no self-update and no SSH or file-storage overrides",
      () =>
        Effect.gen(function* () {
          if (yield* HostProcess.isWindows) return;
          const { limits } = yield* probeWith({
            script: [
              `[ "$1 $2" = "usage --json" ] || exit 9`,
              `[ "$HOME" = "$(dirname "$0")/home" ] || exit 8`,
              `[ -z "$SSH_CONNECTION" ] && [ -z "$AGY_ACP_FORCE_FILE_STORAGE" ] && [ -z "$GEMINI_HOME" ] || exit 7`,
              `[ "$AGY_CLI_DISABLE_AUTO_UPDATE" = "true" ] || exit 6`,
              `printf '%s' '${USAGE_OUTPUT}'`,
            ].join("\n"),
          });
          expect(limits.unavailable).toBeUndefined();
          expect(limits.windows).toMatchObject([
            { id: "gemini-5h", kind: "session", label: "Gemini 5 hour", usedPercent: 75 },
          ]);
        }).pipe(Effect.scoped),
    );

    it.effect.each([
      {
        name: "a signed-out agy",
        script: "echo 'You are not logged into Antigravity.' >&2; exit 1",
        expected: { reason: "unsupported", message: expect.stringContaining("sign in") },
      },
      {
        name: "a runtime older than 1.5.22",
        version: "1.5.21",
        script: "exit 9",
        expected: { reason: "unsupported", message: expect.stringContaining("1.5.22") },
      },
      {
        name: "a failed read",
        script: "echo 'network unreachable' >&2; exit 1",
        expected: { reason: "probeFailed" },
      },
      {
        name: "an API-key instance",
        authMethod: "gemini-api-key" as const,
        script: "exit 9",
        expected: { reason: "unsupported" },
      },
    ])("reports $name as unavailable", ({ script, version, authMethod, expected }) =>
      Effect.gen(function* () {
        if (yield* HostProcess.isWindows) return;
        const { limits } = yield* probeWith({
          script,
          ...(version === undefined ? {} : { version }),
          ...(authMethod === undefined ? {} : { authMethod }),
        });
        expect(limits.windows).toEqual([]);
        expect(limits.unavailable).toMatchObject(expected);
      }).pipe(Effect.scoped),
    );
  });
});
