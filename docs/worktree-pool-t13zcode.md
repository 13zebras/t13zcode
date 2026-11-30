# Worktree Pool for t13z Code

Nov 30, 2026 · @Tom

## Why build it into the fork

Building the worktree pool into t13z Code makes sense, and the fork has an advantage Treehouse doesn't. Treehouse has to guess when a worktree is in use by scanning processes and tracking leases, because any shell or agent could be using it.

t13z launches the agents itself, so it knows exactly when a session starts and ends. A slot's lifetime can be tied to the session directly, which removes a whole class of edge cases.

## Main risks

The risk isn't building it, it's what happens outside the app's view. Most of Treehouse's robustness exists for three situations:

- **Crashes.** The app dies mid-session and on restart thinks a slot is free when an agent left uncommitted work in it.
- **Concurrency.** Two agents request a slot at the same moment, or two app windows each think they own the pool.
- **Outside use.** You cd into a slot from a terminal and start working, and the app hands it to an agent.

Covering those gets most of what matters.

## What to build in

1. **Lock around acquire and return.** Keep pool state in a small JSON file, write it atomically (temp file then rename), and hold a file lock while picking a slot. Double allocation becomes impossible, even across two app instances.
2. **Each acquisition gets a lease ID.** Store it with the slot and make release conditional on the ID matching. A late "session ended" event then can't free a slot already handed to another agent.
3. **Define "safe to recycle" as clean plus pushed, not merged.** With squash merges, an ancestry check against main never passes and slots look permanently busy. Instead require no tracked changes, no untracked files, and HEAD contained in some remote-tracking ref. A slot that fails the check is left alone and flagged in the UI.
4. **Reset instead of rebase.** Run `git fetch`, `git checkout --detach origin/main`, `git reset --hard`, then `git clean -fd`. Leave out `-x` so node\_modules and build caches survive. Create the Linear branch at acquire time, not at release.
5. **Install only when needed.** Store a hash of `pnpm-lock.yaml` per slot and run `pnpm install` only when it changes.
6. **Reconcile on startup.** Compare the state file against `git worktree list` and the disk, and run `git worktree prune`. Anything unaccounted for is quarantined, not free.
7. **Clean up processes on release.** Kill the dev servers and watchers the session started, and confirm they're gone before recycling.
8. **Give each slot a fixed port range.** For example, slot 3 always gets 3300–3399, so parallel dev servers never collide.
9. **Serialize git network operations.** Concurrent fetches against one repo can contend on ref locks, so run one at a time through a shared queue.

## A middle option

Start by having t13z call Treehouse, then replace it with an in-house module once the needed behaviors are clear. Treehouse was designed for programs to call it: `treehouse get --lease --json` returns a path and lease ID, and `treehouse return --if-lease-id` releases it safely.

That gets the robustness with very little code. The cost is an external binary, which cuts against keeping the fork self-contained. Treehouse is MIT-licensed, so borrowing its logic later is fine with attribution.

## Keep it isolated

Put the pool logic in its own module behind a small interface: acquire, release, status, reconcile. That keeps merges from upstream T3 Code painless.
