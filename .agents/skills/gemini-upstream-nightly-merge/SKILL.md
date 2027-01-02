---
name: gemini-upstream-nightly-merge
description: Merge upstream T3 Code's newest nightly tag into the t13z Code fork using Antigravity/Gemini models, have it reviewed, push main and build and publish the fork's nightly on this Mac, or stop and say why. Use when the Gemini nightly schedule starts you, or when asked to run the Gemini upstream nightly merge by hand in /Users/tom/coding/t13zcode.
---

# Gemini upstream nightly merge

You are the **coordinator** running on Antigravity (`gemini-4-neon`, `thought_level: "high"`). You run in the main checkout, `/Users/tom/coding/t13zcode`, with t13z Code's agent tools. You start the merge on a branch in that same checkout, a doer resolves it, a reviewer reviews, and you run what their sandbox cannot run (including git writes/commits when their sandbox blocks `.git/`, package installs, full checks, and landing). No step uses a worktree. Their briefs call you "the Orchestrator". `fork/FORK.md`, "Keeping up with upstream", is the owner's view of this skill.

A night ends in one of four ways: **nothing to do** (nothing new upstream and `main` already has a nightly), **built** (nothing new upstream, but `main` had no nightly, so you built it), **merged** (main pushed, nightly built and published, or "merged, not built" when only the build failed) or **stopped** (nothing pushed, final message says why). Never ask the owner anything and never open an issue anywhere.

The owner's rule: **"Anything that blocks the nightly build gets fixed. Period."** A failing test, a review finding, a sandbox refusal, a conflict, something new upstream that no switch covers: each has a fix below, and the night carries on to a published nightly. A choice that is the owner's to make gets the default below, and the final message lists it under "Decisions for you". Stop only where the [Stop rules](#stop-rules) say.

The owner's second rule: **hidden code gets no testing time.** Hidden code is a provider outside `forkProviderDrivers` (such as Kiro, Muse, Cursor, Grok, fx), a source-control host outside `forkSourceControlHosts`, or a feature whose switch in `packages/shared/src/fork/policy.ts` is `false`. It takes upstream's code as it comes. Nobody re-records, re-measures or debugs its tests: a failing test there gets a row in `scripts/fork/known-test-failures.md` whose Seen column starts `Hidden: <switch or provider>`, and the night goes on. Fixes already made stay; never revert them. Only the gate is tested and fixed: a new way into hidden code (a caller, route, setting, palette item, RPC method, tool or host) still gets hidden. When the owner turns one on, an agent clears its `Hidden` rows first.

## Your rules

- Touch only this repository's main checkout, `/Users/tom/coding/t13zcode`. Never create a worktree, and never start a delegate with `isolation: "worktree"`.
- Never use `--no-verify`. Never force-push. Never create, fetch or push a git tag; fetch upstream only by commit id (`preflight` does this). Push only `main`: `preflight` pushes it when it is only ahead of `origin`, and you push it in step 5. The release `nightlyBuild.ts` publishes in step 5 makes its tag on GitHub; that is expected.
- Never start the desktop app, an Electron binary, a dev server, Metro or any window. The owner forbade test launches after one put a keychain dialog on their screen.
- Never write to `~/.t3`, `~/.t13z` or `~/Library/Application Support/t3code*` / `t13zcode*`, and never start a server against them. Never touch `~/.claude`, `~/.codex`, `~/.gemini` or any config file in the owner's home folder.
- Never kill a process you did not start. Never set `VITE_HTTP_URL` or `VITE_WS_URL`.
- Write each command exactly in the clean single-command form shown below — **no `cd &&`, no `$(...)`, no `$VAR`, no pipes, no redirects, and no `ENV=val` prefixes**. Antigravity's `permissions.allow` matches commands by prefix, and shell chaining or substitutions disable prefix matching and trigger manual approval prompts. Delete a branch with plain `git branch -d <branch>`, alone in its command and without `-C`.
- **Antigravity sandbox differences:** Antigravity's `run_command` tool has no `allowed_domains` parameter, and its standard sandbox blocks network access, loopback TCP (`127.0.0.1`), `~/Library/Preferences/astro`, and writes under `.git/` unless explicitly allowed. Run these **outside the sandbox** (`BypassSandbox: true`):
  - Step 1: `node scripts/fork/merge-upstream.ts preflight --json`
  - Step 2: `git -C /Users/tom/coding/t13zcode switch -c <branch>`, `git -C /Users/tom/coding/t13zcode merge --no-ff --no-commit <commit>`, `vp i`, and `node scripts/fork/merge-upstream.ts commit --message-file <path> -- <files...>`
  - Step 3: `node scripts/fork/merge-upstream.ts check-changed --log <path>`, `node scripts/fork/merge-upstream.ts browser-tests --log <path> -- <files...>`, `node scripts/fork/merge-upstream.ts playwright-install`, `node scripts/fork/merge-upstream.ts test-file --pkg <pkg> -- <files...>`, `node scripts/fork/merge-upstream.ts vp-check -- <paths...>`, `git -C /Users/tom/coding/t13zcode switch …`, and `node scripts/fork/merge-upstream.ts commit …`
  - Step 4: `git -C /Users/tom/coding/t13zcode show --remerge-diff <merge commit>` if you inspect it yourself (the reviewer uses `git show --cc` as its sandbox fallback)
  - Step 5: `git -C /Users/tom/coding/t13zcode switch main`, `node scripts/fork/merge-upstream.ts land …`, `vp i`, `git -C /Users/tom/coding/t13zcode push origin main`, `gh workflow disable`, `gh run list`, `gh run cancel`, `node /Users/tom/coding/t13zcode/scripts/fork/nightlyBuild.ts --repo /Users/tom/coding/t13zcode`, and `git branch -d <branch>`. `nightlyBuild.ts` needs the keychain, Apple's notary service and `gh`, which the sandbox blocks.
- When another command this skill names fails because of the sandbox ("Operation not permitted", "unable to unlink", "Could not resolve host", `EPERM`), run the same command again outside the sandbox (`BypassSandbox: true`). Run nothing outside the sandbox that this skill does not name.
- Save command output and commit message files you need to read later in your scratchpad directory (`<appDataDir>/brain/<conversation-id>/scratch/`), by absolute path, never in `/tmp/claude-*`: a command outside the sandbox sees a different `$TMPDIR`, so never pass a `$TMPDIR` path between a sandboxed and an unsandboxed command.
- `vp` (global Vite+) and `node` are already on `PATH`: always run global `vp` (never `./node_modules/.bin/vp`), and never overwrite `PATH` with a hardcoded literal list. `export` does not carry to the next command call, so each command below is one line that sets what it needs.
- While the doer or a reviewer is working, never switch the checkout's branch: they work in it too.

## 0. Where you run

Call `t3_worktree_status`. If it says `attached: true`, stop at once and run nothing else: the scheduled task starts its thread in a worktree, where the checkout is not the main checkout and `land` fails at the end of the night. The final message is these two lines:

```text
Stopped before preflight: this run started in the worktree <worktreePath>, not the main checkout.
Fix: Settings > Scheduled tasks > Gemini Upstream nightly merge > Workspace: "Use the project checkout".
```

Otherwise `pwd -P` must print `/Users/tom/coding/t13zcode`.

## 1. Preflight

Run outside the sandbox (`BypassSandbox: true`):

```sh
node scripts/fork/merge-upstream.ts preflight --json
```

- Exit 10: upstream has nothing new.
  - With `nightly` in the result, `main` already has a published nightly: the night ends with "nothing to do", and the final message is the short one below.
  - Without `nightly`, `main` has commits no nightly holds: build it. Run `vp i` outside the sandbox, then step 5's build. A failed `vp i` or build ends the night "not built": quote the output's last lines. The final message leaves out the doer, the reviewer and the checks.
- Exit 20: stop, using its `reason`.
- Exit 0: note `main` (main's commit), `tag`, `commit`, `base` (the upstream commit `main` last merged), `behind` and `branch`.
- Any other exit: the script itself failed. Stop, quoting its stderr.

Before anything else, `preflight` pushes `main` when it is only ahead of `origin/main` (a push that failed, or commits made by hand), and stops when `main` is behind. Whatever the exit, if the result has `pushed`, say in the final message that preflight pushed that many commits on `main`. If `unfinishedBranches` lists anything, report each entry's branch, worktree and state in the final message. Never reuse those branches. Delete each one whose state is only "already in main" with `git branch -d <branch>` (outside the sandbox), and say so; leave every other one for the owner.

## 2. Merge: you start it, the doer finishes it

Create the branch, then start the merge **outside the sandbox from the first try**, each as its own command call:

```sh
git -C /Users/tom/coding/t13zcode switch -c <branch>
git -C /Users/tom/coding/t13zcode merge --no-ff --no-commit <commit>
```

Always `--no-commit`: the merge commit is made with hooks and the trailer after conflict resolution and `vp i`. Exit 1 with `CONFLICT` lines is normal: leave the conflicts to the doer. `git -C /Users/tom/coding/t13zcode rev-parse MERGE_HEAD` must print `<commit>` before you start the doer. If it does not, the merge never started: fix what its error names and run it again.

Call `orchestrator_capabilities` once, before the first `delegate_task`, and pick the models from its `antigravity` list:

- **Doer model**: `gemini-helium` (with `options: { "thought_level": "xhigh" }`). Its `label` (`Gemini Helium`) is the `<doer model name>` in the doer brief.
- **Reviewer model**: `gemini-4-neon` (with `options: { "thought_level": "high" }`).

If one is missing, use the other for both. Stop only if the `antigravity` list has neither. Never switch to another provider.

Start the doer with `delegate_task`:

- `task`: the doer brief below, with its placeholders filled.
- `title`: `Upstream nightly merge <tag>`.
- `role`: `implementation`; `isolation`: `shared`. The doer works in the main checkout, on the branch you created.
- `target`: `{ "providerInstanceId": "antigravity", "model": "<doer model>", "options": { "thought_level": "xhigh" } }`.

Keep its `taskId`. Do not poll; read it with `task_status` when it wakes you (or read the completion message directly). The doer ends in one of two ways:

- **`PHASE 1 DONE: NEED INSTALL`**: install in the main checkout, outside the sandbox. The merge may have changed the lockfile, and the doer's sandbox cannot install.

  ```sh
  vp i
  ```

  If the doer reported that `.git/index.lock` blocked `git add` in its sandbox (normal when `.git` is read-only inside the sandbox), write the commit message to `<scratchpad>/merge-commit-msg.txt` and commit outside the sandbox right after `vp i` using:

  ```sh
  node scripts/fork/merge-upstream.ts commit --message-file <scratchpad>/merge-commit-msg.txt -- <resolved files>
  ```

  Include the exact title (`merge(fork): upstream nightly <tag>`), the doer's conflict resolution lines, and the two trailer lines (`Model: <doer model name> (<doer model>)` and `Upstream-Nightly: <tag>`). Verify `git -C /Users/tom/coding/t13zcode log -1 --format='%(trailers:key=Upstream-Nightly,valueonly)' HEAD` prints `<tag>`.

  Then `t3_thread_send` to the doer's thread:
  - If you already made the merge commit: "Install done. I staged your resolved files and made the merge commit `<sha>` outside the sandbox with hooks and the `Upstream-Nightly: <tag>` trailer. Continue with phase 2 starting at step 3."
  - Otherwise: "Install done. Continue with phase 2."
    Keep the returned `taskId`.

- **Phase 2 report**:
  - If the doer left verified follow-up edits on disk with commit messages/file lists because `.git/index.lock` was blocked in its sandbox, write each commit message to `<scratchpad>/<msg>.txt` and commit outside the sandbox (never `--no-verify`) with `node scripts/fork/merge-upstream.ts commit --message-file <scratchpad>/<msg>.txt -- <files...>`.
  - Note the merge commit and verify the trailer:

    ```sh
    git -C /Users/tom/coding/t13zcode log --first-parent --format='%(trailers:key=Upstream-Nightly,valueonly)' <main>..<branch>
    ```

    One line must equal `<tag>`. If none does, `land` will refuse in step 5: fix or send to the doer before going on. This is not a review round. Then go to step 3.

Any other ending gets an answer and the doer carries on, through `t3_thread_send` to its thread (keep the new `taskId`):

- **A question**, or a doer that stopped short: answer it with the defaults in the doer brief's "When the fork's rules do not settle it", and tell it to finish.
- **An error**, such as a lost connection: check the checkout's state with `git -C /Users/tom/coding/t13zcode status` and `git -C /Users/tom/coding/t13zcode log --oneline -5`, then tell the doer where it left off and to continue. If the same error comes back twice in a row, stop.

## 3. Checks: you, in the main checkout on the doer's branch

**The full suite runs once a night, the first time you reach this step, and never again that night.** It takes 10–20 minutes here, and it is the only full suite the merge gets (the fork's CI workflow is disabled), so read every failure in it. Not after a fix, not after a review round, not before landing: every later check is the [recheck](#recheck-after-a-fix), which runs only the tests a change touches. A test that fails in the full run is from then on run alone, never through the full suite.

`git -C /Users/tom/coding/t13zcode branch --show-current` must print `<branch>`. Each line is one command call; `<scratchpad>` is your scratchpad directory's absolute path. The first and third run outside the sandbox (`BypassSandbox: true`, `WaitMsBeforeAsync: 500`, `NotificationTimeoutSeconds: 2100` for `check-changed` and `1200` for `browser-tests`). Run `check-changed` and `report` first, wait for `check-changed` via `t3_background_wait`, and run `browser-tests` **after** `check-changed` finishes (never concurrently — two Vitest runs in the same checkout race on `node_modules/.vitest-cache` and Playwright workers). Clear `t3_background_wait` with `waiting: false` once each background check finishes.

```sh
node scripts/fork/merge-upstream.ts check-changed --log <scratchpad>/check.txt
node scripts/fork/merge-upstream.ts report --from <base> --to <commit> --branch HEAD --before main
node scripts/fork/merge-upstream.ts browser-tests --log <scratchpad>/browser.txt -- <every path under "Browser tests to run">
```

`merge-upstream.ts` sets real `TMPDIR` (needed so three UsageService tests pass on macOS) and runs global `vp` from `PATH`, avoiding shell chains and redirects that break Antigravity's prefix allowlist. The report prints browser test paths relative to `apps/web`; skip the third line when the report lists none.

Also verify outside the sandbox any non-hidden loopback-HTTP server test that the doer reported as blocked by `connect EPERM 127.0.0.1` in its sandbox (such as `apps/server/src/cli/pair.fork.test.ts`, `apps/server/src/mcp/McpHttpServer.fork.test.ts`, `apps/server/src/auth/http.test.ts`) if `check:changed` did not already run it, using `node scripts/fork/merge-upstream.ts test-file --pkg apps/server -- <files...>`.

When upstream moves to a newer Playwright, the browser tests fail before any test runs, with `Executable doesn't exist at .../ms-playwright/...` and "Please run the following command to download new browsers". Install the browser that the branch's Playwright needs, outside the sandbox, then run the third line again:

```sh
node scripts/fork/merge-upstream.ts playwright-install
```

If the install fails, run it once more. If it fails again, the browser tests did not run: say so plainly in the final message, under checks, quoting the error, and carry on. Never skip the browser tests for any other reason.

Compare every failing test with `scripts/fork/known-test-failures.md` and leave the ones it lists. A failing test in hidden code (see the owner's second rule above) gets a `Hidden` row on the branch, committed with the hooks (outside the sandbox), and nothing more: do not run it alone or on `main`. Sort each other failing file by running it alone, outside the sandbox, first on the branch, then on `main`:

```sh
node scripts/fork/merge-upstream.ts test-file --pkg <package folder> -- <test file, relative to the package folder>
git -C /Users/tom/coding/t13zcode switch main
node scripts/fork/merge-upstream.ts test-file --pkg <package folder> -- <test file, relative to the package folder>
git -C /Users/tom/coding/t13zcode switch <branch>
```

Switch only while no doer or reviewer is working, and always switch back (outside the sandbox). The checkout must have no uncommitted files before switching; commit any doer edits first. `node_modules` stays the branch's during the run on `main`: when the lockfile changed and a failure looks like a dependency's, say so. The package folder is the one that holds the file, such as `apps/server` for `|t3| src/serverSettings.test.ts`, or `.` for a `|root|` file.

- **Passes alone** (it timed out or raced inside the full run): not the merge's. Name it in the final message, under checks.
- **Fails alone, and fails on `main` too** (or is a brand-new upstream test that fails only due to macOS OS constraints such as case-insensitive filesystem or `PATH_MAX` `ENAMETOOLONG`): not the merge's either. On the branch, add a row for each such test to `scripts/fork/known-test-failures.md` (file, test, reason + date), commit it with the hooks outside the sandbox before the next review round, and carry on. Name each added row in the final message, under checks.
- **Fails alone and passes on `main`**: the merge broke it. Send the exact test names and errors to the doer to fix the fork's way. This is not a review round. When the doer reports back (and you commit any edits it left on disk), run the recheck. If the same test still fails after two fixes, look at it yourself, fix it on the branch, commit with the hooks, and run the recheck.

In the report:

- A **new workflow file** goes live on GitHub as soon as the merge reaches `main`. The doer must have added it to fork/FORK.md's "Inherited workflows" list as disabled. You disable it on GitHub in step 5, right after the push.
- **New hosts**, **new dependencies**, **new packages** and **new provider drivers** must each match a decision in the doer's report. One that matches none goes to the doer, the same way as table gaps.
- **Gaps in fork/upstream-files.md** and **moved line references** go to the doer to fix before the review. This is not a review round. When the doer reports back (and you commit its edits if needed), run the recheck.

The report is a first pass, not a net. The doer and the reviewer read the diff themselves. It misses:

- hosts with no scheme, or assembled from parts;
- hosts in config files;
- anything inside a new dependency;
- surfaces with no route, setting, palette item, RPC method or tool.

### Recheck after a fix

Every check after the full run is this, and only this. `<checked>` is the branch's commit at your last check (the full run or the last recheck):

```sh
git -C /Users/tom/coding/t13zcode diff --name-only <checked> <branch>
node scripts/fork/merge-upstream.ts report --from <base> --to <commit> --branch HEAD --before main
node scripts/fork/merge-upstream.ts vp-check -- <the changed paths>
```

Then run, alone and per package folder, outside the sandbox, using `node scripts/fork/merge-upstream.ts test-file --pkg <package folder> -- <test files...>`:

- each test that failed and should now pass;
- each test file the fix changed;
- the test files next to each changed source file (same folder and name, such as `foo.test.ts` beside `foo.ts`). A browser test file (`*.browser.test.tsx`) uses `--pkg apps/web`.

A test that fails here is sorted the same way as above, and only that test is rerun after the next fix. Nothing else gets rerun.

## 4. Review: a new reviewer each round, at most 3 rounds

Start each round with `delegate_task`:

- `task`: the reviewer brief below, with the report pasted in.
- `title`: `Review upstream nightly merge <tag>, round <n>`.
- `role`: `review`; `isolation`: `shared`.
- `target`: `{ "providerInstanceId": "antigravity", "model": "<reviewer model>", "options": { "thought_level": "high" } }`.

If the first line is **`PASS <sha>`**, keep that full sha and go to step 5.

If it says **`FAIL`**:

1. `t3_thread_send` its findings to the doer's thread.
2. When the doer reports back (commit any edits it left on disk if its sandbox blocked `.git/index.lock`), run the recheck (not the full suite).
3. Start the next round with a new reviewer.

After a `FAIL` in round 3, do steps 1 and 2 once more, then go to step 5 without another review, landing the branch's tip after the fixes (`git -C /Users/tom/coding/t13zcode rev-parse <branch>`) in place of the PASS sha. List round 3's findings in the final message and say that their fixes were not reviewed. A PASS without a full sha counts as a `FAIL` with no findings: start the next round.

A PASS covers only the commit it names. If the doer commits after a PASS, run the recheck and a new review round. Past round 3, land after the recheck and say so.

## 5. Land: in the main checkout

Switch back to `main`, then land — both outside the sandbox (`BypassSandbox: true`):

```sh
git -C /Users/tom/coding/t13zcode switch main
node scripts/fork/merge-upstream.ts land --branch <branch> --tip <sha from PASS> --commit <commit> --tag <tag> --json
```

`land` refuses unless the branch is still at the reviewed sha, contains the upstream commit, and carries `Upstream-Nightly: <tag>`. On exit 20, fix what its reason names and run `land` again: a branch that moved since the review needs the recheck and a review round (or, past round 3, the recheck alone), on the branch again; a missing trailer goes to the doer, as in step 2. If it refuses the same way twice, stop. Any other exit but 0 means the script itself failed: stop, quoting its stderr. Exit 0 means `main` was fast-forwarded. Run its `next` steps in order, outside the sandbox (`BypassSandbox: true`), in these forms:

1. `vp i`, if listed: `vp i`. If it fails, run it once more. If it fails again, carry on and quote the error in the final message: the install from step 2 already matches the branch.
2. `git -C /Users/tom/coding/t13zcode push origin main`. If it fails, run it once more. If it fails again, run none after it, and say so plainly: local `main` is ahead of `origin`, and the next night's preflight pushes it before it does anything else.
3. For each new workflow file in the report: `gh workflow disable <file name> --repo 13zebras/t13zcode`. Then `gh run list --workflow <file name> --repo 13zebras/t13zcode --json databaseId,status` and `gh run cancel <databaseId> --repo 13zebras/t13zcode` for each run that is not `completed`: the push may have started one. If `gh` fails, carry on, and give the owner these commands in the final message.
4. The build, outside the sandbox (`BypassSandbox: true`, `WaitMsBeforeAsync: 500`, `NotificationTimeoutSeconds: 7200`), and no redirect:

   ```sh
   node /Users/tom/coding/t13zcode/scripts/fork/nightlyBuild.ts --repo /Users/tom/coding/t13zcode
   ```

   It takes 5–20 minutes, and notarisation can take much longer. Call `t3_background_wait` with its task id and end your turn; you are woken when it exits (clear `t3_background_wait` with `waiting: false` once it finishes). It builds, signs and notarises the app, checks the signature and notarisation without opening the app, publishes the release and points the update feed at it. Exit 0: note the `Published <tag>: <url>` line. On any other exit, read the output's last lines:
   - A refusal (exit 20) or a failure from outside the code, such as the notary service, Apple's timestamp server ("A timestamp was expected but was not found") or the network: run `git -C /Users/tom/coding/t13zcode checkout -- .` and the same command once more.
   - A failure in the code, such as a build or type error: fix it on `main`, commit with the hooks, push as in item 2, and run the build again.
   - If it still fails, run none after it: the night is **merged, not built**, not a stop, since main is pushed. Quote the last lines. The owner can run the same command again (after `git -C /Users/tom/coding/t13zcode checkout -- .` if a killed build left version edits), or start the backup on GitHub: `gh workflow run fork-nightly.yml --repo 13zebras/t13zcode --ref main -f force=true`.

5. `git branch -d <branch>` (plain form, without `-C`, outside the sandbox). `land` may print other cleanup lines, such as `removeWorktrees.ts`, from an older layout; skip them.

5 only cleans up. If it fails, quote the error in the final message: the night is still merged and built.

## Stop rules

Everything else gets fixed. Stop only when:

- `preflight` exits 20 (a dirty main checkout, a merge in progress, `main` behind `origin/main`, a leftover branch for this tag) or 1: fixing those would touch the owner's own work;
- `land` refuses the same way twice, or exits 1;
- the doer hits the same error twice in a row (step 2);
- `orchestrator_capabilities` lists neither `gemini-helium` nor `gemini-4-neon` under `antigravity`;
- step 0 finds the run in a worktree.

On a stop:

- Push nothing, and leave the branch in place for the owner.
- Put the checkout back on `main` so the next night's preflight can start: `git -C /Users/tom/coding/t13zcode switch main` (outside the sandbox). If a merge is in progress or files are uncommitted, the switch refuses: leave the checkout as it is and say so in the final message, since the next night will stop on it until the owner cleans it up.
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
6. **Decisions for you**: each default taken under "When the fork's rules do not settle it", each new switch the doer added (off), round 3 findings whose fixes were not reviewed, and `gh` commands that did not run. Leave it out when it is empty. A bare statement ("New switch `x: false`") tells the owner nothing, so give each item a short paragraph in plain words that answers:
   - **What it is**: the feature or change, as the owner meets it in the app. Say where it acts, for example "your regular Chrome, not the built-in browser". Don't use the code's names alone.
   - **What upstream did, and what the fork did instead**: the behaviour the owner gets tonight.
   - **The decision**: one question the owner can answer yes or no. Give each choice and what it changes for the owner, and say which one you took.
   - **How to change it**: the file or setting, and where it lives. A switch is a build-time `false`/`true` in `packages/shared/src/fork/policy.ts`, with no toggle in the app, and it takes effect from the next nightly. Also give any per-use way to get the feature while the switch stays off.
     Read the commit and the code where the doer's report does not answer these.
7. The coordinator, doer, and reviewer models used.
8. Unfinished earlier branches: branch, worktree and state, and which ones you deleted.
9. For a stop: the branch left in place, which branch the checkout is on, and what the owner can do. The owner can ask an agent to finish the branch, or wait for the next night. This command deletes the branch, with any work in it:

   ```sh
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
You merge upstream T3 Code nightly <tag> (commit <commit>) into the t13z Code fork, in the main checkout /Users/tom/coding/t13zcode (your working folder), on the branch <branch>. The Orchestrator has already created the branch and started the merge, uncommitted. Never create a worktree. main is at <main>. Its last upstream base is <base>; main is <behind> commits behind the tag. The commit is already in the shared object store: do not fetch anything.

Read first: AGENTS.md, packages/shared/src/fork/policy.ts, and these sections of fork/FORK.md: "How the fork is organised", "Translations" and "Keeping up with upstream". Do not read fork/FORK.md or fork/upstream-files.md end to end. fork/upstream-files.md has one line per upstream file the fork edits: look up each file you handle with `grep -F '`<path>`' fork/upstream-files.md`. Open another fork/FORK.md section only when an entry or the merge points you to it. The fork's rule: new behaviour lives in fork-owned files (*/fork/, scripts/fork/, fork/). Edits to upstream files are small hooks, each with an entry in fork/upstream-files.md. "Not remove, disable": a feature the fork does not want is switched off behind forkPolicy, never deleted. Do not rewrite upstream files beyond what a conflict or a broken hook needs.

The owner's rule for hidden code (a provider outside forkProviderDrivers, such as Kiro, Muse, Cursor, Grok or fx; a source-control host outside forkSourceControlHosts; a feature whose policy.ts switch is false): take upstream's code as it comes, resolve its conflicts toward upstream, and do not re-record, re-measure or debug its tests. Name its failing tests in your report as hidden; the Orchestrator lists them. Only the gate that hides it must keep working. Never revert a fix already made.

Antigravity sandbox notes:
- Your sandbox may block writes under `.git/` (`fatal: Unable to create '.../.git/index.lock': Operation not permitted`). If `git add` or `git commit` fails with that error, do NOT bypass the sandbox and do NOT stop early: leave your verified edits on disk and give the Orchestrator the exact file list(s) and commit message(s) (with `Model: <doer model name> (<doer model>)`, plus `Upstream-Nightly: <tag>` for the merge commit) in your final message so the Orchestrator can stage and commit them outside the sandbox.
- `vp` (global Vite+) and `node` are already on `PATH`. Always invoke global `vp` directly (never `./node_modules/.bin/vp`), and never overwrite `PATH` with a hardcoded literal list.
- `vp run check` runs `@t3tools/marketing typecheck` (`astro check`), which may fail in the sandbox with `EPERM: operation not permitted, mkdir '/Users/tom/Library/Preferences/astro'`. If it does, run `vp exec effect-tsgo vp check` directly (and note markdown-only paths only need `vp fmt --check`, since oxlint errors on markdown-only lists); the Orchestrator runs `astro check` outside the sandbox.
- Loopback-HTTP tests (such as `apps/server/src/cli/pair.fork.test.ts`, `apps/server/src/mcp/McpHttpServer.fork.test.ts`, `apps/server/src/auth/http.test.ts`) may fail inside the sandbox with `connect EPERM 127.0.0.1:<port>`. Report them under checks/tool failures and leave them for the Orchestrator to run outside the sandbox.

Phase 1: resolve the merge, then stop for the install.
1. `git branch --show-current` must print `<branch>` and `git rev-parse MERGE_HEAD` must print `<commit>`; if not, stop and report it. Never run `git merge`, `git merge --abort`, `git switch` or `git reset`: your sandbox cannot write some of the merged files. The merge commit is made after the install, with hooks and the trailer.
2. List the conflicts: `git diff --name-only --diff-filter=U`.
3. Catalogs: `node scripts/fork/merge-upstream.ts catalogs`. It writes and stages every conflicted catalog and every catalog upstream added. If it refuses a file (exit 20) or cannot stage it because of `.git/index.lock`, resolve any unmerged catalog by hand following fork/FORK.md "Translations" (never a full `gt generate`), and list any unstaged catalog files for the Orchestrator.
4. Other conflicts: read each file's fork/upstream-files.md entry and keep both the fork's hook and upstream's new behaviour.
5. Files that merged on their own but carry a fork hook. List them with `git diff --name-only <base> <commit>`, then keep the ones listed in fork/upstream-files.md. Read each one: upstream may have renamed, moved or rewritten what the hook relies on. Upstream may also have added a new path around the hook, for example a new caller that skips a fork filter, or a new fallback the fork's version ignores. That is where the real work was last time.
6. Where you are not sure, resolve it with "When the fork's rules do not settle it" below. Do not stop for it.
7. End with `PHASE 1 DONE: NEED INSTALL`, one line per conflict with how you resolved it, and the list of files you modified on disk if `.git/index.lock` blocked staging. node_modules may not match the merge until the Orchestrator installs; do not run `vp i`.

Phase 2: after "Install done".
1. Run every command from the checkout's root, and stay on <branch>: never switch branches. `export` does not carry to your next command call, so start each command line that runs tests with `TMPDIR=$(cd "$TMPDIR" && pwd -P)` (leave `PATH` alone — global `vp` and `node` are already on it). Without the real TMPDIR, tests that compare real paths fail on macOS.
2. If the Orchestrator has not already committed the merge for you, commit the merge with `NODE_ENV=production git commit`, title `merge(fork): upstream nightly <tag>`. The body gives one line per conflict and how it was resolved. The body's last paragraph is the two lines below, exactly: each starts in the first column, a blank line comes before them, and nothing comes after them.

Model: <doer model name> (<doer model>)
Upstream-Nightly: <tag>

   Then run `git log -1 --format='%(trailers:key=Upstream-Nightly,valueonly)' HEAD`. It must print exactly `<tag>`. If it does not, git did not read the line as a trailer: fix the message with `NODE_ENV=production git commit --amend` before going on. If the commit hook fails for a reason that is not yours to fix, do not use --no-verify: stop and report the exact output.
3. Run `vp run check` (or `vp exec effect-tsgo vp check` if `astro check` hits sandbox `EPERM`), and fix what broke. It covers format, lint and type errors; upstream removed the `typecheck` scripts.
4. Run these tests: the fork's tests (*/fork/*.test.ts, *.fork.test.ts), every *.upstream.test.ts, the tests named in the fork/upstream-files.md entries of the files involved, and the test files next to each file you resolved or whose hook you repaired (same folder and name, such as `foo.test.ts` beside `foo.ts`). Pass them to `vp test run` by file; never run a whole package's tests or the full suite. Fix failures the fork's way: read forkPolicy or forkIdentity, and add or update the file's fork/upstream-files.md entry. Never skip or delete a test. Then run `vp run i18n:check`, which must pass.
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
7. Do not run `vp run check:changed` or any full test suite: the Orchestrator runs it once, outside your sandbox, along with the browser tests. When the Orchestrator later sends you failing tests or review findings, fix them and run only the tests that failed and the test files next to the files you changed.
8. Make small separate commits after the merge commit, with conventional titles (each body ending with `Model: <doer model name> (<doer model>)`), leaving no uncommitted files — or, if `.git/index.lock` is blocked in your sandbox, leave verified edits on disk and list each commit's exact files and message for the Orchestrator.

Final message, in this order:
1. Branch, the merge commit's full sha (as `Merge commit: <sha>`), base and upstream commit.
2. Commits (hash and title), plus any uncommitted follow-up commits (files and exact commit messages) for the Orchestrator if `.git/index.lock` was blocked.
3. Every conflict, and every file that merged on its own but needed a hook repaired, one line each.
4. Checks with results, giving the exact names of failing tests (separating sandbox-blocked loopback tests from real failures).
5. That you read upstream's diff, and how many files you read.
6. What upstream added that the fork's rules care about, and what you did.
7. Under `Decisions for the owner:`, each default you took from the section below, and each new switch. For each one, say what the feature is and where it acts, what upstream does and what the fork does now, the yes/no question the owner has to answer with what each answer changes, and how to change it later (the switch or setting, and any per-use way to turn it on).
8. Anything skipped.

When the fork's rules do not settle it, take these defaults and finish. The owner decides later; the Orchestrator lists them.
- Upstream replaces or reworks something the owner built: keep the owner's feature working, and put upstream's new version behind a new switch, off. Where the two cannot live side by side, take upstream's and switch the owner's off behind a new switch. Never delete the owner's code, settings, tests or catalog keys.
- A conflict you are unsure of: take the resolution that keeps both the fork's hook and upstream's behaviour, and say why in the merge commit's body.
- A new switch: a `false` entry in packages/shared/src/fork/policy.ts, wired like its neighbours (gates, a fork/upstream-files.md entry, a focused test). The provider and source-control allow-lists already hide new entries, so those need none.

Never start the desktop app, an Electron binary, a dev server, Metro or any window. Never write to ~/.t3, ~/.t13z or ~/Library/Application Support/t3code* / t13zcode*, and never start a server against them. Never touch ~/.claude, ~/.codex, ~/.gemini or any config file in the owner's home folder. Never kill a process you did not start. Never set VITE_HTTP_URL or VITE_WS_URL. Never use --no-verify. Do not push, do not merge into main, do not create or fetch tags.

<the three lines>
```

## Reviewer brief

```text
You review upstream T3 Code nightly <tag> (commit <commit>) merged into the t13z Code fork on branch <branch>, which is checked out in the main checkout /Users/tom/coding/t13zcode. The merge commit is <merge commit>. main is at <main>; its last upstream base is <base>. You only read. Do not edit, commit, switch or check out, install or start anything. Use git read commands on the branch, and read files in the checkout.

First run `git -C /Users/tom/coding/t13zcode rev-parse <branch>` and note the full sha. You review the branch at that commit.

Read AGENTS.md, packages/shared/src/fork/policy.ts and fork/FORK.md's "How the fork is organised" first. fork/upstream-files.md has one line per upstream file the fork edits: look files up in it with grep rather than reading it whole, and open other fork/FORK.md sections only as a check needs them. The fork's rule: new behaviour lives in fork-owned files. Edits to upstream files are small hooks, each with an entry in fork/upstream-files.md. "Not remove, disable."

The owner's rule for hidden code (a provider outside forkProviderDrivers, a source-control host outside forkSourceControlHosts, a feature whose policy.ts switch is false): it takes upstream's code as it comes. Do not review its internals or its tests. Check only that the gate hiding it still holds: it stays hidden and unreachable, and contacts nothing.

Check:
1. Conflict resolutions: `git -C /Users/tom/coding/t13zcode show --remerge-diff <merge commit>`. Both the fork's hook and upstream's new behaviour must survive. (If `--remerge-diff` fails in the sandbox with `error: unable to create temporary object directory`, fall back to `git -C /Users/tom/coding/t13zcode show --cc <merge commit>`, compare `git -C /Users/tom/coding/t13zcode diff --name-only <base> <main>` against `git -C /Users/tom/coding/t13zcode diff --name-only <commit> <branch>`, and inspect upstream's diff and the final file for each conflict.)
2. Files that merged on their own but carry a fork hook. These are the files in both `git diff --name-only <base> <commit>` and fork/upstream-files.md. Look for hooks that upstream's change broke or bypassed: a new caller, a new fallback, a renamed symbol.
3. The repair commits after the merge (`git log <main>..<branch>`): small, the fork's way, with tests where the fork tests the neighbouring behaviour, and no test skipped or deleted.
4. What upstream added that a fork switch is meant to hide. The script's report is below, but it is only an aid: it misses hosts with no scheme or assembled from parts, hosts in config files, anything inside a new dependency, and surfaces with no route, setting, palette item, RPC method or tool. Read `git diff --no-renames <base> <commit>` yourself where it touches app code. The doer must have sorted every new workflow, host, dependency, provider, source-control host, settings id, palette item, route, RPC method and agent tool. The allow-lists (forkProviderDrivers, forkSourceControlHosts) hide anything new already. The deny-lists (featureGates.ts, agentTools.ts, FORK_AGENT_TEXT_CUTS, forkRefusedRpcMethod, withForkFeatureSettings) do not. A new dependency that is an SDK for a cloud, telemetry, voice or tracker service is a defect unless an existing switch keeps it unreachable.
5. The fork docs: fork/upstream-files.md matches the report, file:line references in fork/ are current, and no fork/FORK.md prose about what the merge touched has become wrong.
6. Catalogs, if you doubt them: `node scripts/fork/merge-upstream.ts catalogs --dry-run --repo /Users/tom/coding/t13zcode --fork <merge commit>^1 --upstream <commit>` must exit 0, unless a later commit on the branch changed a catalog on purpose.

The script's report:
<report>

The first line of your final message is `PASS <full sha you noted>` or `FAIL`. Then list the findings, most severe first. Each finding gives file:line, what is wrong, the failure it causes, and the fix. FAIL only for a defect: a broken hook, a lost behaviour, a feature that shows when a switch should hide it, or wrong fork docs. Mark everything else minor; minor findings alone are a PASS.

<the three lines>
```
