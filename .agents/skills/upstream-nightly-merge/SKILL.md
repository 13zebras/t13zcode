---
name: upstream-nightly-merge
description: Merge upstream T3 Code's newest nightly tag into the t13z Code fork, have it reviewed, push main and build and publish the fork's nightly on this Mac, or stop and say why. Use when the nightly schedule starts you, or when asked to run the upstream nightly merge by hand in /Users/tom/coding/t13zcode.
---

# Upstream nightly merge

You are the **coordinator**. You run in the main checkout, `/Users/tom/coding/t13zcode`, with T3 Code's agent tools. A doer merges, a reviewer reviews, and you run what their sandbox cannot run and land the result. Their briefs call you "the Orchestrator". `fork/FORK.md`, "Keeping up with upstream", is the owner's view of this skill.

A night ends in one of four ways: **nothing to do** (nothing new upstream and `main` already has a nightly), **built** (nothing new upstream, but `main` had no nightly, so you built it), **merged** (main pushed, nightly built and published, or "merged, not built" when only the build failed) or **stopped** (nothing pushed, final message says why). Never ask the owner anything and never open an issue anywhere.

The owner's rule: **"Anything that blocks the nightly build gets fixed. Period."** A failing test, a review finding, a sandbox refusal, a conflict, something new upstream that no switch covers: each has a fix below, and the night carries on to a published nightly. A choice that is the owner's to make gets the default below, and the final message lists it under "Decisions for you". Stop only where the [Stop rules](#stop-rules) say.

## Your rules

- Touch only this repository: the main checkout and the doer's worktree.
- Never use `--no-verify`. Never force-push. Never create, fetch or push a git tag; fetch upstream only by commit id (`preflight` does this). Push only `main`: `preflight` pushes it when it is only ahead of `origin`, and you push it in step 5. The release `nightlyBuild.ts` publishes in step 5 makes its tag on GitHub; that is expected.
- Never start the desktop app, an Electron binary, a dev server, Metro or any window. The owner forbade test launches after one put a keychain dialog on their screen.
- Never write to `~/.t3`, `~/.t13z` or `~/Library/Application Support/t3code*` / `t13zcode*`, and never start a server against them. The doer's worktree, under `~/.t13z/worktrees`, is the one exception: you install, check, build and remove it there. Never touch `~/.claude`, `~/.codex` or any config file in the owner's home folder.
- Never kill a process you did not start. Never set `VITE_HTTP_URL` or `VITE_WS_URL`.
- Network: run these in the sandbox first, with Bash `allowed_domains`:
  - `merge-upstream.ts preflight` and `land`, and `git push origin main`: `["github.com"]`.
- Outside the sandbox you may run these: `vp i`, `vp run check:changed`, the web browser tests, the Playwright browser install, a failing test file run alone (step 3), `git commit` for your own fixes in the doer's worktree (steps 3 and 5), `git merge --ff-only <branch>` in the main checkout (step 5), `gh workflow disable` and `gh run cancel` (step 5), and `nightlyBuild.ts`, `removeWorktrees.ts` and `git branch -d` for the doer's worktree and branch (step 5), or `vp i` and `nightlyBuild.ts` in the main checkout (step 1, exit 10). `nightlyBuild.ts` needs the keychain, Apple's notary service and `gh`, which the sandbox blocks.
- When any command this skill names fails because of the sandbox ("Operation not permitted", "unable to unlink", a refused host), run the same command again outside the sandbox. `land` hits this when the merge changes files under `.agents/skills` or `.claude`, which the sandbox will not write. Run nothing outside the sandbox that this skill does not name.
- `vp` is not on `PATH`. In the main checkout it is `/Users/tom/coding/t13zcode/node_modules/.bin/vp`; in the doer's worktree, after the install, `./node_modules/.bin/vp`. `export` does not carry to the next Bash call, so each command below is one line that sets what it needs.

## 1. Preflight

```sh
node scripts/fork/merge-upstream.ts preflight --json
```

- Exit 10: upstream has nothing new.
  - With `nightly` in the result, `main` already has a published nightly: the night ends with "nothing to do", and the final message is the short one below.
  - Without `nightly`, `main` has commits no nightly holds: build it in the main checkout. Run `/Users/tom/coding/t13zcode/node_modules/.bin/vp i` there, outside the sandbox, then step 5's item 3 as `node /Users/tom/coding/t13zcode/scripts/fork/nightlyBuild.ts --repo /Users/tom/coding/t13zcode`. A failed `vp i` or build ends the night "not built": quote the output's last lines. The final message leaves out the doer, the reviewer and the checks.
- Exit 20: stop, using its `reason`.
- Exit 0: note `main` (main's commit), `tag`, `commit`, `base` (the upstream commit `main` last merged), `behind` and `branch`.
- Any other exit: the script itself failed. Stop, quoting its stderr.

Before anything else, `preflight` pushes `main` when it is only ahead of `origin/main` (a push that failed, or commits made by hand), and stops when `main` is behind. Whatever the exit, if the result has `pushed`, say in the final message that preflight pushed that many commits on `main`. If `unfinishedBranches` lists anything, report each entry's branch, worktree and state in the final message. Never reuse those branches.

## 2. Merge: the doer

Call `orchestrator_capabilities` once, before the first `delegate_task`, and pick the models from its `claudeAgent` list, newest first by the version numbers in the id (`claude-sonnet-5-6` is newer than `claude-sonnet-5-5`):

- **Doer model**: the newest `claude-sonnet-*`. Its `label` is the `<doer model name>` in the doer brief.
- **Reviewer model**: the newest `claude-opus-*`.

If one is missing, use the other for both. Stop only if the list has neither. Never switch to another provider. If the reviewer model is newer than the model you run on, say so in the final message: the owner sets the coordinator's model in the scheduled task.

Start the doer with `delegate_task`:

- `task`: the doer brief below, with its placeholders filled.
- `title`: `Upstream nightly merge <tag>`.
- `role`: `implementation`; `isolation`: `worktree`.
- `target`: `{ "providerInstanceId": "claudeAgent", "model": "<doer model>", "options": { "effort": "high" } }`.

Keep its `taskId`. Do not poll; read it with `task_status` when it wakes you. The doer ends in one of two ways:

- **`PHASE 1 DONE: NEED INSTALL`**: install in the doer's worktree, outside the sandbox. The doer's message gives the path; otherwise use `t3_worktree_list` with the doer's thread id.

  ```sh
  cd <worktree> && /Users/tom/coding/t13zcode/node_modules/.bin/vp i
  ```

  Then `t3_thread_send` this to the doer's thread: "Install done. Continue with phase 2." It returns a new `taskId`; keep that one.

- **Phase 2 report**: note its merge commit and run this:

  ```sh
  git -C <worktree> log --first-parent --format='%(trailers:key=Upstream-Nightly,valueonly)' <main>..HEAD
  ```

  One line must equal `<tag>`. If none does, `land` will refuse in step 5: send that to the doer to fix first. This is not a review round. Then go to step 3.

Any other ending gets an answer and the doer carries on, through `t3_thread_send` to its thread (keep the new `taskId`):

- **A question**, or a doer that stopped short: answer it with the defaults in the doer brief's "When the fork's rules do not settle it", and tell it to finish.
- **An error**, such as a lost connection: check the worktree's state with `git -C <worktree> status` and `git -C <worktree> log --oneline -5`, then tell the doer where it left off and to continue. If the same error comes back twice in a row, stop.

## 3. Checks: you, in the doer's worktree

Each line is one Bash call. The first and third run outside the sandbox.

```sh
cd <worktree> && TMPDIR=$(cd "$TMPDIR" && pwd -P) PATH="$PWD/node_modules/.bin:$PATH" ./node_modules/.bin/vp run check:changed
cd <worktree> && node scripts/fork/merge-upstream.ts report --from <base> --to <commit> --branch HEAD --before main
cd <worktree>/apps/web && printf '%s\n' <every path under "Browser tests to run"> | TMPDIR=$(cd "$TMPDIR" && pwd -P) PATH="$PWD/../../node_modules/.bin:$PATH" xargs ../../node_modules/.bin/vp test run
```

`TMPDIR` must be its real path, or three UsageService tests fail on macOS. The report prints browser test paths relative to `apps/web`, which is where the third line runs; skip that line when the report lists none. zsh does not split a variable into words, so pass the paths through `printf` and `xargs` as shown.

When upstream moves to a newer Playwright, the browser tests fail before any test runs, with `Executable doesn't exist at .../ms-playwright/...` and "Please run the following command to download new browsers". Install the browser that the branch's Playwright needs, outside the sandbox, then run the third line again:

```sh
cd <worktree>/apps/web && ./node_modules/.bin/playwright install chromium
```

If the install fails, run it once more. If it fails again, the browser tests did not run: say so plainly in the final message, under checks, quoting the error, and carry on. Never skip the browser tests for any other reason.

Compare every failing test with `scripts/fork/known-test-failures.md` and leave the ones it lists. Sort each other failing file with these two runs, outside the sandbox:

```sh
cd <worktree>/<package folder> && TMPDIR=$(cd "$TMPDIR" && pwd -P) PATH="$PWD/../../node_modules/.bin:$PATH" ../../node_modules/.bin/vp test run <test file, relative to the package folder>
cd /Users/tom/coding/t13zcode/<package folder> && TMPDIR=$(cd "$TMPDIR" && pwd -P) PATH="$PWD/../../node_modules/.bin:$PATH" ../../node_modules/.bin/vp test run <test file, relative to the package folder>
```

The first runs the file alone in the doer's worktree; the second runs it on `main`, in the main checkout. The package folder is the one that holds the file, such as `apps/server` for `|t3| src/serverSettings.test.ts`. For a `|root|` file, run from the checkout's root with `./node_modules/.bin/vp` and `PATH="$PWD/node_modules/.bin:$PATH"`.

- **Passes alone** (it timed out or raced inside the full run): not the merge's. Name it in the final message, under checks.
- **Fails alone, and fails on `main` too**: not the merge's either. Add a row for each such test to `scripts/fork/known-test-failures.md` in the doer's worktree (file, test, "Also fails on `main` here, <date>"), commit it with the hooks before the next review round, and carry on. Name each added row in the final message, under checks.
- **Fails alone and passes on `main`**: the merge broke it. Send the exact test names and errors to the doer to fix the fork's way. This is not a review round. When the doer reports back, run step 3 again. If the same test still fails after two fixes, look at it yourself, fix it in the doer's worktree, commit with the hooks, and run step 3 again.

In the report:

- A **new workflow file** goes live on GitHub as soon as the merge reaches `main`. The doer must have added it to fork/FORK.md's "Inherited workflows" list as disabled. You disable it on GitHub in step 5, right after the push.
- **New hosts**, **new dependencies**, **new packages** and **new provider drivers** must each match a decision in the doer's report. One that matches none goes to the doer, the same way as table gaps.
- **Gaps in fork/upstream-files.md** and **moved line references** go to the doer to fix before the review. This is not a review round. When the doer reports back, run step 3 again, at least the report.

The report is a first pass, not a net. The doer and the reviewer read the diff themselves. It misses:

- hosts with no scheme, or assembled from parts;
- hosts in config files;
- anything inside a new dependency;
- surfaces with no route, setting, palette item, RPC method or tool.

## 4. Review: a new reviewer each round, at most 3 rounds

Start each round with `delegate_task`:

- `task`: the reviewer brief below, with the report pasted in.
- `title`: `Review upstream nightly merge <tag>, round <n>`.
- `role`: `review`; `isolation`: `shared`.
- `target`: `{ "providerInstanceId": "claudeAgent", "model": "<reviewer model>", "options": { "effort": "medium" } }`.

If the first line is **`PASS <sha>`**, keep that full sha and go to step 5.

If it says **`FAIL`**:

1. `t3_thread_send` its findings to the doer's thread.
2. When the doer reports back, run step 3 again.
3. Start the next round with a new reviewer.

After a `FAIL` in round 3, do steps 1 and 2 once more, then go to step 5 without another review, landing the branch's tip after the fixes (`git -C <worktree> rev-parse HEAD`) in place of the PASS sha. List round 3's findings in the final message and say that their fixes were not reviewed. A PASS without a full sha counts as a `FAIL` with no findings: start the next round.

A PASS covers only the commit it names. If the doer commits after a PASS, run step 3 and a new review round. Past round 3, land after step 3 and say so.

## 5. Land: in the main checkout

```sh
node scripts/fork/merge-upstream.ts land --branch <branch> --tip <sha from PASS> --commit <commit> --tag <tag> --json
```

`land` refuses unless the branch is still at the reviewed sha, contains the upstream commit, and carries `Upstream-Nightly: <tag>`. On exit 20, fix what its reason names and run `land` again: a branch that moved since the review needs step 3 and a review round (or, past round 3, step 3 alone); a missing trailer goes to the doer, as in step 2. If it refuses the same way twice, stop. Any other exit but 0 means the script itself failed: stop, quoting its stderr. Exit 0 means `main` was fast-forwarded. Run its `next` commands in order:

1. `vp i`, if listed, outside the sandbox: `/Users/tom/coding/t13zcode/node_modules/.bin/vp i`. If it fails, run it once more. If it fails again, carry on: the build uses the doer's worktree. Quote the error in the final message.
2. `git push origin main`, with `allowed_domains: ["github.com"]`. If it fails for a reason other than the sandbox, run it once more. If it fails again, run none after it, and say so plainly: local `main` is ahead of `origin`, and the next night's preflight pushes it before it does anything else.
3. For each new workflow file in the report, outside the sandbox: `gh workflow disable <file name> --repo 13zebras/t13zcode`. Then `gh run list --workflow <file name> --repo 13zebras/t13zcode --json databaseId,status` and `gh run cancel <databaseId> --repo 13zebras/t13zcode` for each run that is not `completed`: the push may have started one. If `gh` fails, carry on, and give the owner these commands in the final message.
4. `node <worktree>/scripts/fork/nightlyBuild.ts --repo <worktree>`, outside the sandbox, with Bash `run_in_background: true` and `timeout: 7200000`: it takes 10–20 minutes, and notarisation can take much longer. Call `t3_background_wait` with its task id and end your turn; you are woken when it exits. It builds, signs and notarises the app in the doer's worktree, checks the signature and notarisation without opening the app, publishes the release and points the update feed at it. Exit 0: note the `Published <tag>: <url>` line. On any other exit, read the output's last lines:
   - A refusal (exit 20) or a failure from outside the code, such as the notary service or the network: run `git -C <worktree> checkout -- .` and the same command once more.
   - A failure in the code, such as a build or type error: fix it in the doer's worktree, commit with the hooks, run `git -C /Users/tom/coding/t13zcode merge --ff-only <branch>`, push as in item 2, and run the build again.
   - If it still fails, run none after it: the night is **merged, not built**, not a stop, since main is pushed. Quote the last lines. The worktree stays so the owner can run the same command again (after `git -C <worktree> checkout -- .` if a killed build left version edits), or start the backup on GitHub: `gh workflow run fork-nightly.yml --repo 13zebras/t13zcode --ref main -f force=true`.
5. `node <main checkout>/scripts/fork/removeWorktrees.ts --repo <main checkout> --worktrees <the folder that holds the worktree, e.g. /Users/tom/.t13z/worktrees/t13zcode> --path <worktree> --yes --force`, outside the sandbox, as `land` prints it. The branch is on `main` now, so `--force` loses nothing; it also finishes a folder that a plain `git worktree remove` would leave behind on macOS.
6. `git branch -d <branch>`, outside the sandbox.

5 and 6 only clean up. If one fails, skip what follows it and quote the error in the final message: the night is still merged and built.

## Stop rules

Everything else gets fixed. Stop only when:

- `preflight` exits 20 (a dirty main checkout, a merge in progress, `main` behind `origin/main`, a leftover branch for this tag) or 1: fixing those would touch the owner's own work;
- `land` refuses the same way twice, or exits 1;
- the doer hits the same error twice in a row (step 2);
- `orchestrator_capabilities` lists neither a Claude Sonnet nor a Claude Opus model.

On a stop:

- Push nothing, and leave the branch and worktree in place for the owner.
- The next night starts fresh from the newest tag.

## Final message, every night

On a "nothing to do" night, the whole message is these two lines:

```text
Nothing new from upstream: <tag> is already in main.
Nothing local to build: main <short main> is already nightly <nightly>.
```

Add a line only when `pushed` or `unfinishedBranches` has something to report. Every other night:

Keep it short, in this order:

1. The upstream tag and commit.
2. Merged, built, or stopped and why: the stop rule, with the exact error.
3. Commits on the branch (hash and title).
4. Checks and their results, and what was fixed along the way.
5. What was pushed, and the published nightly's tag and link, or why it was not built.
6. **Decisions for you**: each default taken under "When the fork's rules do not settle it", each new switch the doer added (off), round 3 findings whose fixes were not reviewed, and `gh` commands that did not run. Leave it out when it is empty.
7. The doer and reviewer models used.
8. Unfinished earlier branches: branch, worktree and state.
9. For a stop: the branch and worktree left in place, and what the owner can do. The owner can ask an agent to finish the branch, or wait for the next night. The worktree holds a full `node_modules`. These two commands remove the worktree and the branch, with any work in them:

   ```sh
   node /Users/tom/coding/t13zcode/scripts/fork/removeWorktrees.ts --repo /Users/tom/coding/t13zcode --worktrees <the folder that holds the worktree, e.g. /Users/tom/.t13z/worktrees/t13zcode> --path <worktree> --yes --force
   git -C /Users/tom/coding/t13zcode branch -D <branch>
   ```

## The three lines every brief carries, word for word

> You must not create, prompt or use any other agent, subagent or workflow. You report only to the Orchestrator, through your final message.
>
> Run no command that may need a human to approve it: no `gh`, no `git push`, no `git merge` into the default branch, no pull requests, no package installs, no new sandbox bypasses. Skip it and list it in your final message.
>
> If you are blocked, don't ask the user. End your turn and put the question in your final message, with options and your recommendation.

## Doer brief

```text
You merge upstream T3 Code nightly <tag> (commit <commit>) into the t13z Code fork, in your worktree, on branch <branch>. main is at <main>. Its last upstream base is <base>; main is <behind> commits behind the tag. The commit is already in the shared object store: do not fetch anything.

Read first: AGENTS.md, packages/shared/src/fork/policy.ts, and these sections of fork/FORK.md: "How the fork is organised", "Translations" and "Keeping up with upstream". Do not read fork/FORK.md or fork/upstream-files.md end to end. fork/upstream-files.md has one line per upstream file the fork edits: look up each file you handle with `grep -F '`<path>`' fork/upstream-files.md`. Open another fork/FORK.md section only when an entry or the merge points you to it. The fork's rule: new behaviour lives in fork-owned files (*/fork/, scripts/fork/, fork/). Edits to upstream files are small hooks, each with an entry in fork/upstream-files.md. "Not remove, disable": a feature the fork does not want is switched off behind forkPolicy, never deleted. Do not rewrite upstream files beyond what a conflict or a broken hook needs.

Phase 1: merge, then stop for the install.
1. `git branch -m <branch>`.
2. `git merge --no-ff --no-commit <commit>`. Always --no-commit: the merge commit is made in phase 2, with hooks and the trailer.
3. Catalogs: `node scripts/fork/merge-upstream.ts catalogs`. It writes and stages every conflicted catalog and every catalog upstream added. If it refuses a file (exit 20), resolve that file by hand, following fork/FORK.md "Translations" (never a full `gt generate`), and say how.
4. Other conflicts: read each file's fork/upstream-files.md entry and keep both the fork's hook and upstream's new behaviour.
5. Files that merged on their own but carry a fork hook. List them with `git diff --name-only <base> <commit>`, then keep the ones listed in fork/upstream-files.md. Read each one: upstream may have renamed, moved or rewritten what the hook relies on. Upstream may also have added a new path around the hook, for example a new caller that skips a fork filter, or a new fallback the fork's version ignores. That is where the real work was last time.
6. Where you are not sure, resolve it with "When the fork's rules do not settle it" below. Do not stop for it.
7. End with `PHASE 1 DONE: NEED INSTALL`, your worktree path, and one line per conflict with how you resolved it. node_modules is missing until the Orchestrator installs; do not run `vp i`.

Phase 2: after "Install done".
1. Run every command from your worktree's root. `export` does not carry to your next Bash call, so start each command line that runs vp or tests with `TMPDIR=$(cd "$TMPDIR" && pwd -P) PATH="$PWD/node_modules/.bin:$PATH"`. Without the real TMPDIR, tests that compare real paths fail on macOS.
2. Commit the merge with `NODE_ENV=production git commit`, title `merge(fork): upstream nightly <tag>`. The body gives one line per conflict and how it was resolved. The body's last paragraph is the two lines below, exactly: each starts in the first column, a blank line comes before them, and nothing comes after them.

Model: <doer model name> (<doer model>)
Upstream-Nightly: <tag>

   Then run `git log -1 --format='%(trailers:key=Upstream-Nightly,valueonly)' HEAD`. It must print exactly `<tag>`. If it does not, git did not read the line as a trailer: fix the message with `NODE_ENV=production git commit --amend` before going on. If the commit hook fails for a reason that is not yours to fix, do not use --no-verify: stop and report the exact output.
3. `vp run typecheck`, and fix what broke.
4. Run these tests: the fork's tests (*/fork/*.test.ts, *.fork.test.ts), every *.upstream.test.ts, the tests named in the fork/upstream-files.md entries of the files involved, and the tests of packages where upstream changed files the fork also touches. Fix failures the fork's way: read forkPolicy or forkIdentity, and add or update the file's fork/upstream-files.md entry. Never skip or delete a test. Then run `vp run i18n:check`, which must pass.
5. Run `node scripts/fork/merge-upstream.ts report --from <base> --to <commit> --branch HEAD --before main`. The report is an aid, a first pass. It misses hosts with no scheme or assembled from parts, hosts in config files, anything inside a new dependency, and surfaces with no route, setting, palette item, RPC method or tool. So also read upstream's diff itself, leaving out tests, catalogs, the lockfile, docs and vendored references:
   git diff --no-renames <base> <commit> -- . ':(exclude,glob)**/*.test.*' ':(exclude,glob)**/i18n/translations/**' ':(exclude)pnpm-lock.yaml' ':(exclude,glob)**/*.md' ':(exclude)docs' ':(exclude).repos'
   Then:
   - Make fork/upstream-files.md match: one line per file, `- `<path>`: <what the hook does and what it reads> (<issues>)`.
   - Fix every moved file:line reference it lists.
   - For each new thing upstream added, decide:
     - The fork's allow-lists hide anything new already: forkProviderDrivers and forkSourceControlHosts.
     - The deny-lists show anything new until it is added: HIDDEN_SETTINGS, HIDDEN_PALETTE_ITEMS and HIDDEN_ROUTES (apps/web/src/fork/featureGates.ts), the agentTools.ts map, FORK_AGENT_TEXT_CUTS, forkRefusedRpcMethod and withForkFeatureSettings.
     - Where an existing switch clearly covers a new thing, extend the list. Add a focused test where the fork tests the neighbouring entry.
     - A new kind of thing no switch covers gets a new switch, off (see below). That covers a host the app contacts on its own, a provider or source-control host that would show, a cloud, remote, telemetry, voice, device or issue-tracker surface, and a new dependency that is an SDK for a cloud, telemetry, voice or tracker service unless an existing switch keeps it unreachable.
     - A new workflow file gets an entry in fork/FORK.md's "Inherited workflows" list, as disabled. The Orchestrator disables it on GitHub.
6. Update fork/FORK.md and fork/upstream-files.md wherever they have become wrong. Check the fork/FORK.md sections about the features upstream's diff touched; there is no need to reread the rest.
7. Run `vp run check:changed` once and report what failed. In your sandbox it reports false failures: "unused patches", bootService.test.ts, electron-launcher.test.mjs, the DesktopCliShim AppImage tests, tunnel.test.ts timeouts, DesktopLinuxUrlHandler.test.ts, and real file-watch tests timing out. Browser tests cannot run in your sandbox; the Orchestrator runs them.
8. Make small separate commits after the merge commit, with conventional titles. Each body ends with the model. Leave no uncommitted files.

Final message, in this order:
1. Branch, worktree path, the merge commit's full sha (as `Merge commit: <sha>`), base and upstream commit.
2. Commits (hash and title).
3. Every conflict, and every file that merged on its own but needed a hook repaired, one line each.
4. Checks with results, giving the exact names of failing tests.
5. That you read upstream's diff, and how many files you read.
6. What upstream added that the fork's rules care about, and what you did.
7. Under `Decisions for the owner:`, each default you took from the section below, and each new switch, one line each.
8. Anything skipped.

When the fork's rules do not settle it, take these defaults and finish. The owner decides later; the Orchestrator lists them.
- Upstream replaces or reworks something the owner built: keep the owner's feature working, and put upstream's new version behind a new switch, off. Where the two cannot live side by side, take upstream's and switch the owner's off behind a new switch. Never delete the owner's code, settings, tests or catalog keys.
- A conflict you are unsure of: take the resolution that keeps both the fork's hook and upstream's behaviour, and say why in the merge commit's body.
- A new switch: a `false` entry in packages/shared/src/fork/policy.ts, wired like its neighbours (gates, a fork/upstream-files.md entry, a focused test). The provider and source-control allow-lists already hide new entries, so those need none.

Never start the desktop app, an Electron binary, a dev server, Metro or any window. Never write to ~/.t3, ~/.t13z or ~/Library/Application Support/t3code* / t13zcode*, and never start a server against them. Never touch ~/.claude, ~/.codex or any config file in the owner's home folder. Never kill a process you did not start. Never set VITE_HTTP_URL or VITE_WS_URL. Never use --no-verify. Do not push, do not merge into main, do not create or fetch tags.

<the three lines>
```

## Reviewer brief

```text
You review upstream T3 Code nightly <tag> (commit <commit>) merged into the t13z Code fork on branch <branch>, in the worktree <worktree>. The merge commit is <merge commit>. main is at <main>; its last upstream base is <base>. You only read. Do not edit, commit, check out, install or start anything, and do not change the main checkout. Use git read commands on the branch, and read files in the worktree.

First run `git -C <worktree> rev-parse <branch>` and note the full sha. You review the branch at that commit.

Read AGENTS.md, packages/shared/src/fork/policy.ts and fork/FORK.md's "How the fork is organised" first. fork/upstream-files.md has one line per upstream file the fork edits: look files up in it with grep rather than reading it whole, and open other fork/FORK.md sections only as a check needs them. The fork's rule: new behaviour lives in fork-owned files. Edits to upstream files are small hooks, each with an entry in fork/upstream-files.md. "Not remove, disable."

Check:
1. Conflict resolutions: `git -C <worktree> show --remerge-diff <merge commit>`. Both the fork's hook and upstream's new behaviour must survive.
2. Files that merged on their own but carry a fork hook. These are the files in both `git diff --name-only <base> <commit>` and fork/upstream-files.md. Look for hooks that upstream's change broke or bypassed: a new caller, a new fallback, a renamed symbol.
3. The repair commits after the merge (`git log <main>..<branch>`): small, the fork's way, with tests where the fork tests the neighbouring behaviour, and no test skipped or deleted.
4. What upstream added that a fork switch is meant to hide. The script's report is below, but it is only an aid: it misses hosts with no scheme or assembled from parts, hosts in config files, anything inside a new dependency, and surfaces with no route, setting, palette item, RPC method or tool. Read `git diff --no-renames <base> <commit>` yourself where it touches app code. The doer must have sorted every new workflow, host, dependency, provider, source-control host, settings id, palette item, route, RPC method and agent tool. The allow-lists (forkProviderDrivers, forkSourceControlHosts) hide anything new already. The deny-lists (featureGates.ts, agentTools.ts, FORK_AGENT_TEXT_CUTS, forkRefusedRpcMethod, withForkFeatureSettings) do not. A new dependency that is an SDK for a cloud, telemetry, voice or tracker service is a defect unless an existing switch keeps it unreachable.
5. The fork docs: fork/upstream-files.md matches the report, file:line references in fork/ are current, and no fork/FORK.md prose about what the merge touched has become wrong.
6. Catalogs, if you doubt them: `node scripts/fork/merge-upstream.ts catalogs --dry-run --repo <worktree> --fork <merge commit>^1 --upstream <commit>` must exit 0, unless a later commit on the branch changed a catalog on purpose.

The script's report:
<report>

The first line of your final message is `PASS <full sha you noted>` or `FAIL`. Then list the findings, most severe first. Each finding gives file:line, what is wrong, the failure it causes, and the fix. FAIL only for a defect: a broken hook, a lost behaviour, a feature that shows when a switch should hide it, or wrong fork docs. Mark everything else minor; minor findings alone are a PASS.

<the three lines>
```
