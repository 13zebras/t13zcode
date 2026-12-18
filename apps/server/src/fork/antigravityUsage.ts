import { compareSemverVersions } from "@t3tools/shared/semver";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { collectUint8StreamText } from "@t3tools/provider-core/server/collectStreamText";
import { makeUnavailableUsageLimits } from "@t3tools/provider-core/server/usageLimits";

import {
  antigravityUsageOutputToLimits,
  type makeAntigravityUsageProbe as makeUpstreamAntigravityUsageProbe,
} from "../provider/antigravityUsageLimits.ts";

const MIN_VERSION = "1.5.22";
const UPDATE_MESSAGE = `Update Antigravity to ${MIN_VERSION} or newer to see limits.`;
const SIGN_IN_MESSAGE = "Run agy in a terminal and sign in to see Antigravity limits.";
const FAILED_MESSAGE = "Could not read Antigravity limits. Refresh provider status to retry.";

// Shorter names for the rows agy reports; any other row keeps upstream's label.
const FORK_LABELS: Record<string, string> = {
  Session: "Gemini 5 hour",
  Weekly: "Gemini weekly",
  "Claude and GPT session": "Claude/GPT 5 hour",
  "Claude and GPT weekly": "Claude/GPT weekly",
};

/**
 * Upstream copies the instance's token into a private home and fakes an SSH session so `agy usage`
 * reads that copy. The fork runs `agy usage --json` as a terminal does, only without self-updates:
 * the owner's own environment and home, so agy reads the sign-in it keeps for a terminal, which can
 * differ from the one t13z Code's chat uses (upstream forces a token file in the profile).
 */
export const makeAntigravityUsageProbe = Effect.fn("makeForkAntigravityUsageProbe")(function* (
  input: Parameters<typeof makeUpstreamAntigravityUsageProbe>[0],
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  const read = Effect.gen(function* () {
    const checkedAt = DateTime.formatIso(yield* DateTime.now);
    // API-key and Agent Platform sign-ins have no account quota.
    if (input.authMethod !== "oauth-personal" && input.authMethod !== "oauth-business") {
      return makeUnavailableUsageLimits({ checkedAt, reason: "unsupported" });
    }
    const executable = yield* input.executable;
    if (executable.version !== null && compareSemverVersions(executable.version, MIN_VERSION) < 0) {
      return makeUnavailableUsageLimits({
        checkedAt,
        reason: "unsupported",
        message: UPDATE_MESSAGE,
      });
    }
    const child = yield* spawner.spawn(
      ChildProcess.make(executable.executablePath, ["usage", "--json"], {
        // Without this, agy updates itself in the background and the app's `agy update` fails.
        env: { ...input.environment, AGY_CLI_DISABLE_AUTO_UPDATE: "true" },
        extendEnv: false,
        shell: false,
        stdin: "ignore",
      }),
    );
    const [stdout, stderr, exitCode] = yield* Effect.all(
      [
        collectUint8StreamText({ stream: child.stdout, maxBytes: 256 * 1024 }),
        collectUint8StreamText({ stream: child.stderr, maxBytes: 16 * 1024 }),
        child.exitCode,
      ],
      { concurrency: "unbounded" },
    );
    if (Number(exitCode) === 0) {
      const limits = antigravityUsageOutputToLimits(stdout.text, checkedAt);
      return {
        ...limits,
        windows: limits.windows.map((w) => ({ ...w, label: FORK_LABELS[w.label] ?? w.label })),
      };
    }
    if (/please sign in|not logged in/i.test(stderr.text)) {
      return makeUnavailableUsageLimits({
        checkedAt,
        reason: "unsupported",
        message: SIGN_IN_MESSAGE,
      });
    }
    // A PATH or custom executable has no known version until it rejects the subcommand.
    if (/unexpected argument "usage"/.test(stderr.text)) {
      return makeUnavailableUsageLimits({
        checkedAt,
        reason: "unsupported",
        message: UPDATE_MESSAGE,
      });
    }
    return yield* Effect.logWarning("Antigravity usage read failed.", {
      exitCode: Number(exitCode),
    }).pipe(
      Effect.as(
        makeUnavailableUsageLimits({ checkedAt, reason: "probeFailed", message: FAILED_MESSAGE }),
      ),
    );
  });

  return {
    probe: read.pipe(
      Effect.scoped,
      Effect.timeout("30 seconds"),
      Effect.catch(() =>
        Effect.map(DateTime.now, (now) =>
          makeUnavailableUsageLimits({
            checkedAt: DateTime.formatIso(now),
            reason: "probeFailed",
            message: FAILED_MESSAGE,
          }),
        ),
      ),
    ),
    // agy's own sign-in belongs to the owner's terminal; signing out of t13z Code leaves it alone.
    clear: Effect.void,
    // The fork never reads agy's token file, so the account's address stays unknown.
    accountEmail: Effect.undefined,
  };
});
