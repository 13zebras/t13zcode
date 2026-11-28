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
   * The phone app and pairing it through T3 Connect. Today this hides the welcome page's
   * Phone section; 13Z-874 turns off the rest.
   */
  mobileApp: false,
  /**
   * Product analytics. Today this hides the welcome page's usage-data notice; 13Z-869 stops
   * the server sending analytics.
   */
  productAnalytics: false,
} satisfies Readonly<Record<string, boolean>>;
