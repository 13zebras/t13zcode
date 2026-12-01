/** The names t13z Code uses where upstream T3 Code names itself. */
export const forkIdentity = {
  /** Product name for every channel; nightly lives in the version string, not the name. */
  appName: "t13z Code",
  /** Start of every desktop build file name, as in `t13z-Code-1.2.3-arm64.dmg`; upstream uses `T3-Code`. */
  artifactNamePrefix: "t13z-Code",
  bundleId: "com.13zebras.t13zcode",
  /** Dev launcher bundles append a worktree suffix to this; upstream uses `com.t3tools.t3code.dev`. */
  devBundleId: "com.13zebras.t13zcode.dev",
  /** Folder under the home directory; upstream uses `.t3`. Dev state goes in its `dev` folder. */
  stateDirName: ".t13z",
  /** Electron's userData folder name; upstream uses `t3code-v2`. */
  userDataDirName: "t13zcode",
  /** Electron's userData folder name for dev builds; upstream uses `t3code-dev`. */
  devUserDataDirName: "t13zcode-dev",
  /** URL scheme without the colon, as in `t13zcode://`. */
  linkScheme: "t13zcode",
  /** Dev builds' URL scheme; upstream uses `t3code-dev`. */
  devLinkScheme: "t13zcode-dev",
  /** Folder under `/Library/Application Support` holding the managed policy; upstream uses `T3Code`. */
  managedPolicyDirName: "T13ZCode",
  /** GitHub `owner/repo` the desktop updater reads releases from. */
  updateRepository: "13zebras/t13zcode",
} as const;
