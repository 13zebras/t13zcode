/**
 * The fork's privacy and feature switches, one boolean per switch: `true` keeps the
 * feature, `false` turns it off. To change one, flip it here and rebuild; the fork has
 * no in-app toggles. Each switch is added by the issue that wires up its reader.
 */
export const forkPolicy = {
  /**
   * Upstream's desktop app adopts older upstream profile folders (`T3 Code (Alpha)`,
   * `T3 Code (Dev)`, `t3code`) at startup. Those belong to the official app, so the fork
   * never reads them.
   */
  importLegacyProfiles: false,
  /**
   * Product analytics, which the server still sends, so the welcome page keeps its usage-data
   * notice. 13Z-869 sets this to false when it stops the server sending analytics.
   */
  productAnalytics: true,
} satisfies Readonly<Record<string, boolean>>;
