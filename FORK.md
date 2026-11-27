# T13Z Code

**T13Z Code is an unofficial fork based on the T3 Code source code. It is not affiliated with, endorsed by, or maintained by T3 Tools, Inc.** "T3 Code" and the T3 names, logos and icons are trademarks of T3 Tools, Inc.; see [TRADEMARK.md](./TRADEMARK.md). The source code is used under the [MIT License](./LICENSE).

T13Z Code is a personal build of [T3 Code](https://github.com/pingdotgg/t3code) for one Mac: the desktop app and the web UI on that machine. It aims to be easier to read, more private, and smaller, with features it does not use switched off. It is rebuilt every night from upstream's latest code and installed through the app's own update button.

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

## Upstream files touched

| File                           | Reason                                                    | Issue   |
| ------------------------------ | --------------------------------------------------------- | ------- |
| `packages/shared/package.json` | Subpath exports for `./fork/identity` and `./fork/policy` | 13Z-860 |
| `apps/web/src/index.css`       | Imports `./fork/fork.css`                                 | 13Z-860 |

## Checking the table after a merge

The upstream remote is `upstream` (`https://github.com/pingdotgg/t3code.git`, fetched with `--no-tags`).

Everything the fork changes against upstream:

```sh
git diff --stat upstream/main...main
```

Only the upstream files the fork edits or deletes, which should match the table above:

```sh
git diff --name-only --diff-filter=MD upstream/main...main -- . ':!FORK.md' ':!*/fork/*' ':!.github/workflows/fork-*'
```
