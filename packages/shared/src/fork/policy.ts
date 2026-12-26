// Client setting defaults the fork changes live in packages/contracts/src/fork/clientSettings.ts.
/**
 * The fork's privacy and feature switches, one boolean per switch: `true` keeps the
 * feature, `false` turns it off. To change one, flip it here and rebuild; the fork has
 * no in-app toggles. Each switch is added by the issue that wires up its reader.
 */
const policy = {
  /**
   * Upstream's desktop app adopts older upstream profile folders (`T3 Code (Alpha)`,

   * `T3 Code (Dev)`, `t3code`) at startup. Those belong to the official app, so the fork
   * never reads them.
   */
  importLegacyProfiles: false,

  // Privacy

  /**
   * Product analytics to T3's ingest. Off, the server's analytics service does nothing (no
   * identity, queue, timer or request), agent feedback reports stay on this machine, and the welcome
   * page drops its usage-data notice. No environment variable turns it back on.
   */
  productAnalytics: false,

  /** Relay connection traces sent to T3's tracing service. Off whatever the environment says. */
  relayTracing: false,

  /** After five prompts, checks with the server's `gh` login whether you starred upstream, then asks. */
  githubStarPrompt: false,

  /**
   * Icons fetched from other hosts: Google's favicon service for chat links and browser tabs, a
   * site's `/favicon.ico` and provider-supplied logos on tool rows, and ACP registry agent icons.
   * Off, those show the app's bundled icons. Inline icons, project icons from disk and favicons the
   * built-in browser captured from pages you opened stay.
   */
  externalIcons: false,

  /**
   * The provider CLIs' own telemetry: Claude Code's usage metrics, error reports and session
   * surveys, Pi's install ping and attribution headers, and Codex's analytics for `codex exec`.
   * Off, the app passes their opt-outs as defaults that the host environment, an instance's
   * environment settings and its launch args still override. On, nothing is added.
   */
  providerTelemetry: false,

  // Features
  // Upstream counts mobile pairing, Tailscale Serve, guest links, T3 Connect, MCP approval
  // codes and linked-environment codes as remote clients, so they also need `networkAccess`.

  /**
   * Cloud sign-in to T3 Connect, with its passkeys and the Connect onboarding. Off, builds
   * carry no Clerk or relay settings, and signed macOS builds need only a Developer ID
   * certificate: no provisioning profile or passkey entitlements.
   */
  cloudSignIn: false,

  /** Pairing the mobile app, and the App Store and Google Play links. */
  mobileApp: false,

  /** Publishing the server over HTTPS with Tailscale Serve. */
  tailscaleServe: false,

  /** Guest links that share a thread with someone without an account. */
  guestLinks: false,

  /** Linked environments, SSH environments and other saved remote environments. */
  remoteEnvironments: false,

  /** The preview tunnel that opens a thread's dev server on other devices. */
  previewTunnel: false,

  /** Listening beyond 127.0.0.1, and pairing other devices with links or codes. */
  networkAccess: false,

  /** "Use T3 Code in another app": outside agents connecting over MCP. */
  mcpForOtherApps: false,

  /** Switching between the Stable and Nightly update tracks; the app keeps its own. */
  updateTrackSwitch: false,

  /**
   * Update downloads that fetch only the changed blocks, one range request each. GitHub serves
   * uncached ranges of a new release at a few KB/s, so off, every update is one whole-file download.
   */
  differentialUpdates: false,

  /** Voice and dictation: the microphone, Apple Speech and speech model downloads. */
  voice: true,

  /** Snap Shot, the desktop's global shortcut that captures a window into the composer. */
  snapShot: false,

  /**
   * "Use Custom Frontend…" in the desktop View menu: loading the app's UI from a dev server on
   * another address or from a build folder. Off, the menu items are missing and a saved choice is
   * never loaded, so the window always shows the bundled frontend.
   */
  customFrontend: false,

  /**
   * Turning on Claude in Chrome by itself: upstream sets `CLAUDE_CODE_ENABLE_CFC=1` for a Claude
   * session with browser access when a browser here has the extension and Claude's own setting
   * does not say no. Off, the app looks for no extension and sets nothing; `--chrome` in an
   * instance's launch args or that variable in its environment still turns it on.
   */
  claudeInChrome: false,

  /** The Device panel, device settings, device hosts and agent device access. */
  devices: false,

  /** The Issues page and panels, Linear and Jira trackers, and Triage. */
  issues: false,

  /**
   * The Pull requests page, pull request panels and review guides. The pull request badge on
   * thread rows, its status polling and auto-settle of merged threads stay.
   */
  pullRequestPages: false,

  /**
   * Settings > Appearance > "Thread row details" (fork/FORK.md, "Project-organised sidebar"). On, a
   * two-line project-folder row draws the fork's second line, whose items this setting picks,

   * instead of the lines from upstream's arrangeable layout. Cards keep upstream's layout. Off,

   * folder rows follow upstream's layout and the setting is hidden.
   */
  threadRowDetails: true,

  /** Durable workflows from the workflows folder, with their page and webhook triggers. */
  workflows: false,

  /**
   * Upstream's Wrapped 2026 recap (`/wrapped`, sidebar Gift button, palette action, `/wrapped`
   * slash command, and `server.getWrappedHistory`). Off, it is hidden and the server refuses its
   * RPC, since it carries Upstream T3 Code branding and static product-analytics comparisons.
   */
  wrapped: false,

  /**
   * Linking the real `~/.gemini/config/mcp_config.json` into Antigravity's private profile. Off,

   * the profile keeps no MCP servers, so Antigravity text generation (titles, commit messages)
   * stays available; agents get MCP servers from t13z Code's `mcpServers` setting.
   */
  antigravityUserMcpConfig: false,

  // Background work

  /**
   * Automatic pull (Settings > Source control & issues) every 30 seconds under Balanced with no
   * window open. Off, a pull, and the `git fetch` before it, runs only while a window holds an
   * activity lease, focused or not; the one pull at server start stays.
   */
  automaticPullWithoutWindow: false,

  /**
   * Upstream skips a fixed-time scheduled task whose slot passed while the server was off or the
   * Mac slept, until its next slot. Off, the task runs once as soon as the server is back, so the
   * nightly upstream merge still runs on a night the Mac slept through 03:00.
   */
  skipMissedScheduledRuns: false,

  // Look

  /**
   * The fork's stream colours (work log, replies, boxes, status). On, the app sets
   * `data-fork-colors` on <html> and every colour rule in fork.css applies. Off, none does and
   * the app keeps upstream's look; the `--fork-*` variables stay defined but unused.
   */
  streamColors: true,

  /**
   * The Usage page's limits by account, always stacked and in up to two columns
   * (apps/web/src/fork/usage/UsageLimitLedger.tsx, UsageLimitColumns.tsx). Off, the page draws the
   * fork's limit cards instead (apps/web/src/fork/UsageLimitCards.tsx). Read only while
   * `usageLimitPools` is off.
   */
  usageLimitLedger: true,

  /**
   * Upstream's pooled limits (bars that add up an allowance across accounts), on upstream's own
   * Usage page. Upstream dropped its by-account table on 2026-12-15 and went back to pools. On, the
   * page is upstream's and `usageLimitLedger` is ignored. Off, the fork's page shows the limits as
   * `usageLimitLedger` says.
   */
  usageLimitPools: true,

  /**
   * The colour file `t13z-colors.css` in the server's state directory, which the open app
   * applies within a second of a save (fork/FORK.md, "Stream colours"). Off, the server writes and
   * watches nothing and the client applies nothing.
   */
  colorFile: true,
} satisfies Record<string, boolean>;

// Typed as plain booleans so code and tests treat each switch as a setting, not a literal.
export const forkPolicy: Readonly<Record<keyof typeof policy, boolean>> = policy;

/**
 * The provider drivers the fork shows, by driver kind. Any other driver (Cursor, which upstream now
 * labels Grok Build, Grok, Kiro, Muse Code, fx, the ACP registry) is hidden and
 * never started; its stored instances and threads stay. Dev builds also keep the ACP registry
 * (Replay (dev)).
 */
export const forkProviderDrivers: ReadonlyArray<string> = [
  "codex",
  "claudeAgent",
  "antigravity",
  "opencode",
  "pi",
  "githubCopilot",
];

/**
 * The source-control hosts the fork shows, by host kind. Any other host is never contacted and
 * is missing from settings and project pickers; its stored settings and sign-ins stay on disk.
 */
export const forkSourceControlHosts: ReadonlyArray<string> = ["github", "gitlab"];
