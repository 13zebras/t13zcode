# T13Z Code

**T13Z Code is an unofficial fork based on the T3 Code source code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.** "T3 Code" and the T3 names, logos and icons are trademarks of T3 Tools, Inc.; see [TRADEMARK.md](./TRADEMARK.md). The source code is used under the [MIT License](./LICENSE).

T13Z Code is a personal build of [T3 Code](https://github.com/pingdotgg/t3code) for one Mac: the desktop app and the web UI on that machine. The aim is a build that is easier to read, more private and smaller, with the features it does not use switched off. The plan is to rebuild it every night from upstream's latest code and install it through the app's own update button; that nightly build does not exist yet.

## How the fork is organised

The fork has to survive a merge from upstream every night, so:

1. New behaviour goes in fork-owned files that upstream never touches.
2. Edits to upstream files are as small as possible, ideally one-line hooks into the fork-owned files.
3. Every upstream file the fork touches is listed below with its reason. After a merge, that list is the review checklist.

Fork-owned locations:

| Location                               | Holds                                                                               |
| -------------------------------------- | ----------------------------------------------------------------------------------- |
| `packages/shared/src/fork/identity.ts` | App name, bundle id, data folder names, link scheme, update repository              |
| `packages/shared/src/fork/policy.ts`   | Privacy and feature switches. Flip one and rebuild to turn a feature back on or off |
| `packages/shared/src/fork/`            | Fork code shared by server, web and desktop, each file exported from `package.json` |
| `apps/web/src/fork/`                   | Fork web code. `fork.css` holds the fork's colour variables and typography rules    |
| `scripts/fork/`                        | Fork scripts                                                                        |
| `assets/fork/`                         | Fork icons and brand assets                                                         |
| `.github/workflows/fork-*.yml`         | Fork workflows                                                                      |
| `FORK.md`                              | This file                                                                           |

## App identity

`fork/identity.ts` gives the fork its own bundle id, profile folders (`t13zcode`, and `t13zcode-dev` for dev builds), state folder (`~/.t13z`, with dev state in `~/.t13z/dev`), link schemes (`t13zcode://`, `t13zcode-dev://`) and managed policy folder, so it installs and runs beside the official T3 Code without sharing any of them. The product name is "T13Z Code" on every channel; nightly lives only in the version string. `forkPolicy.importLegacyProfiles` keeps the desktop app from adopting the official app's older profile folders.

Left as upstream on purpose: `T3CODE_*` environment variables, the `t3` command, `@t3tools/*` package names, wire protocol names, the in-app `t3-thread://` links, and Linux-only and Windows-only names. Both apps install a `t3` command link, in `~/.local/bin` or `~/bin`. The fork's launcher is marked with its own name, so neither app treats the other's link as its own: Install, Remove and first launch in either app leave the other's `t3` alone, and Install reports when the other app's `t3` runs first on PATH.

The fork publishes no `t3` CLI releases, so `t3 update` and installing `t3` on an SSH remote have no release source and end with an error. They read releases from the fork's own repository so they never put upstream's server in place of the fork's.

## Upstream files touched

| File                                                                         | Reason                                                                                                                  | Issue   |
| ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------- |
| `packages/shared/package.json`                                               | Subpath exports for `./fork/identity` and `./fork/policy`                                                               | 13Z-860 |
| `apps/web/src/index.css`                                                     | Imports `./fork/fork.css`                                                                                               | 13Z-860 |
| `scripts/build-desktop-artifact.ts`                                          | Bundle id, product name, registered link schemes and package name (which names the update download cache) from identity | 13Z-861 |
| `apps/desktop/scripts/electron-launcher.mjs`                                 | Dev launcher bundle id and link scheme from identity                                                                    | 13Z-861 |
| `apps/desktop/src/app/DesktopEnvironment.ts`                                 | Display name and app user model id from identity                                                                        | 13Z-861 |
| `apps/desktop/src/app/DesktopUserData.ts`                                    | Profile folder names from identity; legacy profile adoption behind `forkPolicy.importLegacyProfiles`                    | 13Z-861 |
| `apps/desktop/src/app/DesktopLegacyLocalStorage.ts`                          | V1 Local Storage import behind `forkPolicy.importLegacyProfiles`                                                        | 13Z-861 |
| `apps/desktop/src/app/DesktopStatePaths.ts`                                  | State folder from identity                                                                                              | 13Z-861 |
| `apps/desktop/src/app/DesktopStartupRecovery.ts`                             | Releases page from identity                                                                                             | 13Z-861 |
| `apps/desktop/src/electron/ElectronProtocol.ts`                              | Link schemes from identity                                                                                              | 13Z-861 |
| `apps/server/src/os-jank.ts`                                                 | Default state folder from identity                                                                                      | 13Z-861 |
| `apps/server/src/httpCors.ts`                                                | Desktop renderer origins from identity                                                                                  | 13Z-861 |
| `apps/server/src/cloud/bootService.ts`                                       | launchd label from the bundle id, so it never matches the official app's service                                        | 13Z-861 |
| `apps/server/src/policy/policyTemplates.ts`                                  | macOS configuration profile targets the fork's bundle id                                                                | 13Z-861 |
| `apps/web/src/components/desktopUpdate.logic.ts`                             | Default release repository from identity                                                                                | 13Z-861 |
| `packages/shared/src/managedPolicyFile.ts`                                   | macOS policy folder and managed preferences file from identity                                                          | 13Z-861 |
| `packages/shared/src/codexAuthHandoff.ts`                                    | ChatGPT sign-in hand-off link scheme from identity                                                                      | 13Z-861 |
| `packages/shared/src/providerAuthReturnUrl.ts`                               | Provider sign-in return links accept the fork's schemes                                                                 | 13Z-861 |
| `packages/shared/src/promptLinks.ts`                                         | `new` and `threads` app links use the fork's scheme                                                                     | 13Z-861 |
| `packages/shared/src/remote.ts`                                              | Pairing app links use the fork's scheme                                                                                 | 13Z-861 |
| `scripts/dev-runner.ts`                                                      | Dev home from identity; never passes the official `~/.t3` through as an explicit home                                   | 13Z-861 |
| `apps/desktop/src/app/DesktopCliShim.ts`                                     | `t3` launcher marker names the app, so the two apps never claim each other's `t3`                                       | 13Z-861 |
| `apps/desktop/src/compileCache.ts`                                           | Compile cache folder from identity                                                                                      | 13Z-861 |
| `apps/server/src/cliCompileCache.ts`                                         | Compile cache folder from identity                                                                                      | 13Z-861 |
| `packages/shared/src/cliRelease.ts`                                          | `t3 update`, pinned runtimes and SSH installs read releases from the fork's repository                                  | 13Z-861 |
| `apps/desktop/src/app/DesktopAppIdentity.test.ts`                            | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/desktop/src/app/DesktopClerk.test.ts`                                  | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/desktop/src/app/DesktopEnvironment.test.ts`                            | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/desktop/src/app/DesktopLifecycle.test.ts`                              | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/desktop/src/app/DesktopLinuxUrlHandler.test.ts`                        | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/desktop/src/app/DesktopPreReadyFileSystem.test.ts`                     | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/desktop/src/app/DesktopPreReadyPlatform.test.ts`                       | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/desktop/src/app/DesktopUserData.test.ts`                               | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/desktop/src/window/DesktopWindow.test.ts`                              | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/server/src/cloud/bootService.test.ts`                                  | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/server/src/auth/EnvironmentAuth.test.ts`                               | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/server/src/cli/config.test.ts`                                         | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/server/src/cli/theme.test.ts`                                          | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/server/src/cloud/selfUpdate.test.ts`                                   | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/server/src/serverRuntimeState.test.ts`                                 | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/server/src/ws.test.ts`                                                 | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/web/src/components/desktop/DesktopWebLinkCoordinator.browser.test.tsx` | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/web/src/components/desktopUpdate.logic.test.ts`                        | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `packages/shared/src/promptLinks.test.ts`                                    | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `packages/shared/src/providerAuthReturnUrl.test.ts`                          | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `packages/shared/src/remote.test.ts`                                         | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `scripts/build-desktop-artifact.test.ts`                                     | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/desktop/src/app/DesktopCliCommand.test.ts`                             | Proves the official app's `t3` link survives the fork's Install and Remove                                              | 13Z-861 |
| `apps/server/src/cli/update.test.ts`                                         | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `apps/server/src/cliCompileCache.test.ts`                                    | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |
| `packages/ssh/src/tunnel.test.ts`                                            | Test reads identity or policy instead of upstream literals                                                              | 13Z-861 |

## Checking the table after a merge

The upstream remote is `upstream` (`https://github.com/pingdotgg/t3code.git`, fetched with `--no-tags`).

Everything the fork changes against upstream:

```sh
git diff --stat upstream/main...main
```

Only the upstream files the fork edits, deletes or renames, which should match the table above:

```sh
git diff --name-only --diff-filter=MDR upstream/main...main -- . ':!FORK.md' ':!*/fork/*' ':!.github/workflows/fork-*'
```
