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
  /**
   * Cloud sign-in to T3 Connect, with its passkeys and the Connect onboarding. Off, builds
   * carry no Clerk or relay settings, and signed macOS builds need only a Developer ID
   * certificate: no provisioning profile or passkey entitlements.
   */
  cloudSignIn: false,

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
} satisfies Record<string, boolean>;

// Typed as plain booleans so code and tests treat each switch as a setting, not a literal.
export const forkPolicy: Readonly<Record<keyof typeof policy, boolean>> = policy;
