/** The names T13Z Code uses where upstream T3 Code names itself. */
export const forkIdentity = {
  appName: "T13Z Code",
  bundleId: "com.13zebras.t13zcode",
  /** Folder under the home directory; upstream uses `.t3`. */
  stateDirName: ".t13z",
  /** Electron's userData folder name; upstream uses `t3code-v2`. */
  userDataDirName: "t13zcode",
  /** URL scheme without the colon, as in `t13zcode://`. */
  linkScheme: "t13zcode",
  /** GitHub `owner/repo` the desktop updater reads releases from. */
  updateRepository: "13zebras/t13zcode",
} as const;
