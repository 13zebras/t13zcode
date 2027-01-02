import { forkIdentity } from "./identity.ts";
import { forkPolicy, forkProviderDrivers, forkSourceControlHosts } from "./policy.ts";

interface FeatureSettings {
  readonly guestSharingEnabled: boolean;
  readonly enablePreviewTunnel: boolean;
  readonly enableDeviceSupport: boolean;
  readonly enableAgentDeviceAccess: boolean;
  readonly workflowsEnabled: boolean;
  readonly reviewGuidesEnabled: boolean;
  readonly agentFeedback: { readonly mode: string };
}

/**
 * Turns off the server settings of features the fork disables. The server lays this over
 * every settings value it hands out, so a stored `true` stays on disk but has no effect.
 */
export function withForkFeatureSettings<T extends FeatureSettings>(settings: T): T {
  const clamped = {
    guestSharingEnabled: forkPolicy.guestLinks && settings.guestSharingEnabled,
    enablePreviewTunnel: forkPolicy.previewTunnel && settings.enablePreviewTunnel,
    enableDeviceSupport: forkPolicy.devices && settings.enableDeviceSupport,
    enableAgentDeviceAccess: forkPolicy.devices && settings.enableAgentDeviceAccess,
    workflowsEnabled: forkPolicy.workflows && settings.workflowsEnabled,
    reviewGuidesEnabled: forkPolicy.pullRequestPages && settings.reviewGuidesEnabled,
    // With analytics off a report is sent nowhere, so agents are not asked to file one.
    agentFeedback:
      forkPolicy.productAnalytics || settings.agentFeedback.mode === "off"
        ? settings.agentFeedback
        : { ...settings.agentFeedback, mode: "off" as const },
  };
  return Object.entries(clamped).every(
    ([key, value]) => settings[key as keyof FeatureSettings] === value,
  )
    ? settings
    : { ...settings, ...clamped };
}

/**
 * Removes every T3 Connect setting (Clerk, relay and relay tracing) from the build
 * environment when cloud sign-in is off, so no build embeds them.
 */
export function withoutForkCloudConfig<T extends Record<string, string | undefined>>(env: T): T {
  if (forkPolicy.cloudSignIn) return env;
  return Object.fromEntries(Object.entries(env).filter(([key]) => !CLOUD_KEY.test(key))) as T;
}

const CLOUD_KEY = /^(?:VITE_|EXPO_PUBLIC_)?(?:T3CODE_)?(?:CLERK|RELAY)_/u;

/** What a server or desktop refusal says about a feature the fork turns off. */
export const forkFeatureOffMessage = (feature: string) =>
  `${forkIdentity.appName} has ${feature} turned off.`;
/** `upstream` while a feedback report can be sent, else that the fork has feedback off. */
export const forkFeedbackText = (upstream: string) =>
  forkPolicy.productAnalytics ? upstream : forkFeatureOffMessage("agent feedback");

/**
 * Client RPC methods the server refuses per switch. Pull request pages refuse only methods the
 * hidden page, panels and review guides call; fork/FORK.md lists the methods kept for other features.
 * Agent tools call the services directly, so they are unaffected.
 */
const REFUSED_RPC_METHODS: ReadonlyArray<readonly [boolean, string, ReadonlyArray<string>]> = [
  [
    forkPolicy.issues,
    "Issues and issue trackers are",
    [
      "issues.list",
      "issues.detail",
      "issues.comments",
      "issues.templates",
      "issues.candidates",
      "issues.create",
      "issues.comment",
      "issues.update",
      "issues.setState",
      "issues.react",
      "issues.linkedThreads",
      "issues.summaries",
      "issueTrackers.list",
      "issueTrackers.connect",
      "issueTrackers.bindProject",
      "server.prepareTriage",
    ],
  ],
  [
    forkPolicy.pullRequestPages,
    "The pull requests page and review guides are",
    [
      "pullRequests.listStats",
      "pullRequests.reviewGuide",
      "pullRequests.generateReviewGuide",
      "pullRequests.threadComments",
      "pullRequests.diffFileContents",
      "pullRequests.filesViewed",
      "pullRequests.setFilesViewed",
      "pullRequests.update",
      "pullRequests.comment",
      "pullRequests.updateComment",
      "pullRequests.submitReview",
      "pullRequests.replyToThread",
      "pullRequests.setThreadResolution",
      "pullRequests.setReaction",
      "pullRequests.reviewerCandidates",
      "pullRequests.requestReviewers",
      "pullRequests.labelCandidates",
      "pullRequests.setLabels",
      "pullRequests.artifacts",
    ],
  ],
  [
    forkPolicy.remoteEnvironments,
    "Moving threads to other machines is",
    ["threadHandoff.options", "threadHandoff.start", "threadHandoff.cancel", "threadHandoff.adopt"],
  ],
  [forkPolicy.remoteEnvironments, "Linked environments are", ["captains.moveLinkedThread"]],
  [
    forkPolicy.mobileApp,
    "Home Screen widgets are",
    ["homeWidgets.subscribe", "homeWidgets.applyEdits", "homeWidgets.delete"],
  ],
  [
    forkPolicy.productAnalytics,
    "Product analytics is",
    ["server.reportClientError", "server.setTelemetryTier"],
  ],
  [
    forkPolicy.workflows,
    "Workflows are",
    [
      "workflows.subscribe",
      "workflows.counts",
      "workflows.get",
      "workflows.about",
      "workflows.answer",
      "workflows.resume",
      "workflows.cancel",
      "workflows.getDefinition",
      "workflows.saveDefinition",
      "workflows.deleteDefinition",
    ],
  ],
  [forkPolicy.guestLinks, "Guest links are", ["guestShare.list"]],
  [forkPolicy.wrapped, "Wrapped 2026 is", ["server.getWrappedHistory"]],
];

const refusedRpcMethods = new Map(
  REFUSED_RPC_METHODS.flatMap(([enabled, subject, methods]) =>
    enabled
      ? []
      : methods.map((method) => [method, `${subject} turned off in ${forkIdentity.appName}.`]),
  ),
);

/** Why the server refuses this RPC method, or `undefined` while its feature is on. */
export const forkRefusedRpcMethod = (method: string): string | undefined =>
  refusedRpcMethods.get(method);

const ACP_REGISTRY_DRIVER = "acpRegistry";

/**
 * Whether the fork shows a provider driver. `devBuild` keeps the ACP registry driver too, since
 * the Replay (dev) provider that dev servers seed runs on it.
 */
export const forkKeepsProvider = (driver: string, devBuild = false) =>
  forkProviderDrivers.includes(driver) || (devBuild && driver === ACP_REGISTRY_DRIVER);

/** What the server says about a provider the fork hides, or undefined when it is kept. */
export const forkProviderOffReason = (driver: string, label: string, devBuild = false) =>
  forkKeepsProvider(driver, devBuild) ? undefined : forkFeatureOffMessage(`the ${label} provider`);

export const forkKeepsSourceControlHost = (kind: string) => forkSourceControlHosts.includes(kind);
