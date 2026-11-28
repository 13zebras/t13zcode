import { forkPolicy } from "./policy.ts";

/**
 * Telemetry opt-outs given to every provider process, as defaults under the host environment
 * and an instance's own environment settings. Sources and what each leaves on are in FORK.md.
 * Claude Code reads the first three, Pi the last; no other provider reads these names.
 */
const providerTelemetryOptOutEnvironment: Readonly<Record<string, string>> = {
  DISABLE_TELEMETRY: "1",
  DISABLE_ERROR_REPORTING: "1",
  CLAUDE_CODE_DISABLE_FEEDBACK_SURVEY: "1",
  PI_TELEMETRY: "0",
};

/** `env` with the opt-outs filled in wherever it does not set them itself. */
export function withProviderTelemetryOptOuts(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return forkPolicy.providerTelemetryOptOut
    ? { ...providerTelemetryOptOutEnvironment, ...env }
    : env;
}

/**
 * `codex exec` turns analytics on unless config says otherwise (`codex app-server`, which the app
 * starts without `--analytics-default-enabled`, keeps them off). Goes before the instance's launch
 * args, where a later `-c` for the same key wins.
 */
export function codexExecTelemetryOptOutArgs(): ReadonlyArray<string> {
  return forkPolicy.providerTelemetryOptOut ? ["-c", "analytics.enabled=false"] : [];
}
