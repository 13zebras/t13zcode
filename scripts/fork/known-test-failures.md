# Known test failures on the owner's Mac

Tests that fail on `main` on the owner's Mac, outside any sandbox, for reasons that have nothing to do with the fork. The nightly upstream merge (`.agents/skills/upstream-nightly-merge/SKILL.md`) does not stop for these. Any other failure stops it, except a timeout that passes when its test file is run alone (the agent tries twice). FORK.md, "Keeping up with upstream", explains the rest.

Run the checks with `TMPDIR` set to its real path, `TMPDIR=$(cd "$TMPDIR" && pwd -P)`. Without it, three `UsageService.test.ts` tests fail on macOS, and they are not on this list.

| File                                                       | Test                                                                                                                 | Seen                                                                                             |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `apps/desktop/src/app/DesktopLinuxUrlHandler.test.ts`      | DesktopLinuxUrlHandler theme icons > installs both app id spellings without creating an icon cache                   | Also fails on `main` here, 2026-11-28                                                            |
| `apps/desktop/src/app/DesktopLinuxUrlHandler.test.ts`      | DesktopLinuxUrlHandler theme icons > replaces same-length stale icons and refreshes an existing cache once           | Also fails on `main` here, 2026-11-28                                                            |
| `packages/ssh/src/tunnel.test.ts`                          | ssh tunnel scripts > names missing gzip after verifying with sha256sum                                               | Also fails on `main` here, 2026-11-28                                                            |
| `packages/ssh/src/tunnel.test.ts`                          | ssh tunnel scripts > names missing gzip after verifying with shasum                                                  | Also fails on `main` here, 2026-11-28                                                            |
| `apps/server/src/provider/AntigravityInstallation.test.ts` | Antigravity installation > explains that the linux-arm64 runtime needs 4 KiB pages when it aborts on a 16 KiB kernel | Fails on `main` here when the file is run alone, 2026-11-29; did not fail inside `check:changed` |
| `apps/server/src/vcs/GitVcsDriverCore.test.ts`             | runs background Git in its own lane so user commands never queue behind it                                           | Fails on `main` here when the file is run alone, 2026-11-29; failed in one `check:changed` run   |

Add a row only after the test is seen failing on `main` on this Mac, outside the sandbox, with the date. Remove a row once it passes.
