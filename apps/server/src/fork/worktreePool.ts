import {
  CommandId,
  GitCommandError,
  type OrchestrationV2ServerCommand,
  type ThreadId,
} from "@t3tools/contracts";
import { randomUuidV4 } from "@t3tools/provider-core/server/randomUuid";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import type * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import { removeEmptyDirectory } from "../vcs/removeEmptyDirectory.ts";

const SLOTS = 5;
/** Lives in the slot's git record, not its checkout, so nothing in the checkout can fake it. */
const FREE_MARKER = "t13z-pool-free";
// A claimed slot has no marker until its thread records the path; recovery waits this long.
const RECOVERY_GRACE_MS = 60 * 60 * 1_000;
// A new slot folder stays empty only until `git worktree add` runs; older and empty, it was abandoned.
const ABANDONED_FOLDER_MS = 10 * 60 * 1_000;

type Execute = GitVcsDriver.GitVcsDriver["Service"]["execute"];

/** A missing folder resolves through its nearest existing parent, as git does. */
export const realLocation: (
  target: string,
) => Effect.Effect<string, never, FileSystem.FileSystem | Path.Path> = Effect.fnUntraced(
  function* (target) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const real = yield* fs.realPath(target).pipe(Effect.option);
    if (Option.isSome(real)) return real.value;
    const parent = path.dirname(target);
    if (parent === target) return target;
    return path.join(yield* realLocation(parent), path.basename(target));
  },
);

/** Whether `target` is `<root>/<project>/<1 to SLOTS>` for one of `roots`, with the pool on. */
export const isSlot = Effect.fn("ForkWorktreePool.isSlot")(function* (
  roots: ReadonlyArray<string>,
  target: string,
  enabled: boolean = forkPolicy.worktreePool,
) {
  if (!enabled) return false;
  const path = yield* Path.Path;
  const real = yield* realLocation(path.resolve(target));
  for (const root of roots) {
    const relative = path.relative(yield* realLocation(path.resolve(root)), real);
    const segments = relative.split(path.sep);
    if (
      !path.isAbsolute(relative) &&
      segments.length === 2 &&
      segments[0] !== "" &&
      segments[0] !== ".." &&
      /^[1-9]\d*$/.test(segments[1]!) &&
      Number(segments[1]) <= SLOTS
    )
      return true;
  }
  return false;
});

/** The slot's git record, from the `gitdir:` line of its `.git` file. */
const recordOf = Effect.fnUntraced(function* (slot: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const text = yield* fs.readFileString(path.join(slot, ".git")).pipe(Effect.option);
  const gitdir = Option.getOrUndefined(text)
    ?.match(/^gitdir: (.+)$/m)?.[1]
    ?.trim();
  return gitdir === undefined ? Option.none<string>() : Option.some(path.resolve(slot, gitdir));
});

const markFree = Effect.fnUntraced(function* (slot: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const record = yield* recordOf(slot);
  if (Option.isNone(record)) return;
  yield* fs.writeFileString(path.join(record.value, FREE_MARKER), "");
});

/** Whether `target` is a slot that is free: given back and not yet taken by a new thread. */
export const isFreeSlot = Effect.fn("ForkWorktreePool.isFreeSlot")(function* (
  roots: ReadonlyArray<string>,
  target: string,
) {
  if (!(yield* isSlot(roots, target))) return false;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const record = yield* recordOf(target);
  return (
    Option.isSome(record) &&
    (yield* fs.exists(path.join(record.value, FREE_MARKER)).pipe(Effect.orElseSucceed(() => false)))
  );
});

/**
 * Takes a slot under `projectDir` for a new worktree: a free one (`reused`, already a worktree of
 * this repository) or the first number with no folder yet. Null when all five are busy or the
 * pool is off. Taking the marker and creating the folder each succeed for one caller only.
 */
export const claimSlot = Effect.fn("ForkWorktreePool.claimSlot")(function* (input: {
  readonly projectDir: string;
  /** The repository's `git rev-parse --git-common-dir`. */
  readonly commonDir: string;
  readonly enabled?: boolean;
}) {
  if (!(input.enabled ?? forkPolicy.worktreePool)) return null;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const records = yield* realLocation(path.join(input.commonDir, "worktrees"));
  yield* fs.makeDirectory(input.projectDir, { recursive: true }).pipe(Effect.ignore);
  const createFolder = (slot: string) =>
    fs.makeDirectory(slot).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );
  const now = yield* Clock.currentTimeMillis;
  for (let number = 1; number <= SLOTS; number++) {
    const slot = path.join(input.projectDir, String(number));
    if (yield* createFolder(slot)) return { path: slot, reused: false };
    const record = yield* recordOf(slot);
    if (Option.isSome(record)) {
      // Repositories with the same folder name share a project folder; skip the other's slots.
      if ((yield* realLocation(path.dirname(record.value))) !== records) continue;
      // Node's rm can report success to two callers at once; rename lets exactly one win.
      const claimed = path.join(record.value, `${FREE_MARKER}.${yield* randomUuidV4}`);
      const taken = yield* fs.rename(path.join(record.value, FREE_MARKER), claimed).pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false),
      );
      if (taken) {
        yield* fs.remove(claimed, { force: true }).pipe(Effect.ignore);
        return { path: slot, reused: true };
      }
      continue;
    }
    const abandoned = yield* Effect.gen(function* () {
      const info = yield* fs.stat(slot);
      const modified = Option.getOrUndefined(info.mtime)?.getTime() ?? now;
      return (
        info.type === "Directory" &&
        modified < now - ABANDONED_FOLDER_MS &&
        (yield* fs.readDirectory(slot)).length === 0
      );
    }).pipe(Effect.orElseSucceed(() => false));
    if (abandoned && (yield* removeEmptyDirectory(slot).pipe(Effect.orElseSucceed(() => false))))
      if (yield* createFolder(slot)) return { path: slot, reused: false };
  }
  return null;
});

/**
 * Fills a claimed slot: a new one through `addWorktree` (upstream's `git worktree add`), a reused
 * one by checking out `ref` over whatever the slot still holds, keeping ignored files. A failure
 * frees a reused slot again and removes a new slot's folder while it is still empty.
 */
const checkOutSlot = Effect.fn("ForkWorktreePool.checkOutSlot")(function* <E, R>(input: {
  readonly operation: string;
  readonly slot: { readonly path: string; readonly reused: boolean };
  readonly ref: string;
  readonly execute: Execute;
  readonly addWorktree: Effect.Effect<unknown, E, R>;
}) {
  const slot = input.slot.path;
  if (!input.slot.reused)
    return yield* input.addWorktree.pipe(
      Effect.onError(() => removeEmptyDirectory(slot).pipe(Effect.ignore)),
    );
  const git = (...args: ReadonlyArray<string>) =>
    input.execute({ operation: input.operation, cwd: slot, args, timeoutMs: null });
  // A free slot's own files are disposable: a cancelled launch or a process left running in it
  // may have changed them, and a plain checkout would then refuse for every later launch.
  yield* git("checkout", "--force", "--quiet", input.ref, "--").pipe(
    Effect.andThen(git("clean", "-ffd", "--quiet")),
    // Detach first so the new branch is not left checked out in a free slot.
    Effect.onError(() =>
      git("checkout", "--detach", "--quiet").pipe(
        Effect.ignore,
        Effect.andThen(markFree(slot).pipe(Effect.ignore)),
      ),
    ),
  );
});

/**
 * Gives a slot back instead of removing it: refuses local changes as `git worktree remove` does
 * unless forced, then discards them (ignored files such as `node_modules` stay), detaches HEAD
 * so the branch is free, and marks the slot free. The branch and its commits stay.
 */
export const giveBackSlot = Effect.fn("ForkWorktreePool.giveBackSlot")(function* (input: {
  readonly operation: string;
  readonly slot: string;
  /** The slot's git record. */
  readonly record: string;
  readonly force: boolean;
  readonly execute: Execute;
  /** False leaves the slot claimed, for a caller that frees it itself (`moveThreadsOffSlot`). */
  readonly markFree?: boolean;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = (...args: ReadonlyArray<string>) =>
    input.execute({
      operation: input.operation,
      cwd: input.slot,
      args,
      timeoutMs: null,
      appendTruncationMarker: true,
    });
  const status = yield* git("status", "--porcelain", "--ignore-submodules=none");
  if (status.stdout.trim() !== "") {
    if (!input.force)
      return yield* new GitCommandError({
        operation: input.operation,
        command: "git worktree remove",
        cwd: input.slot,
        detail: `fatal: '${input.slot}' contains modified or untracked files, use --force to delete it`,
      });
    yield* git("reset", "--hard", "--quiet");
    yield* git("clean", "-ffd", "--quiet");
  }
  yield* git("checkout", "--detach", "--quiet");
  if (input.markFree === false) return;
  yield* fs.writeFileString(path.join(input.record, FREE_MARKER), "").pipe(
    Effect.mapError(
      (cause) =>
        new GitCommandError({
          operation: input.operation,
          command: "git worktree remove",
          cwd: input.slot,
          detail: `could not mark the worktree slot '${input.slot}' free`,
          cause,
        }),
    ),
  );
});

/**
 * Frees slots a crash or failed launch left claimed: no live thread uses them, they are clean, and
 * their record has not changed for an hour.
 */
export const recoverSlots = Effect.fn("ForkWorktreePool.recoverSlots")(function* (input: {
  readonly roots: ReadonlyArray<string>;
  readonly threadPaths: ReadonlyArray<string>;
  readonly execute: Execute;
  readonly enabled?: boolean;
}) {
  if (!(input.enabled ?? forkPolicy.worktreePool)) return;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const inUse = new Set(
    yield* Effect.forEach(input.threadPaths, (target) => realLocation(path.resolve(target))),
  );
  const now = yield* Clock.currentTimeMillis;
  const recover = Effect.fnUntraced(function* (slot: string) {
    if (inUse.has(yield* realLocation(slot))) return;
    const record = yield* recordOf(slot);
    if (Option.isNone(record)) return;
    if (yield* fs.exists(path.join(record.value, FREE_MARKER))) return;
    if (yield* fs.exists(path.join(record.value, "locked"))) return;
    const modified = Option.getOrUndefined((yield* fs.stat(record.value)).mtime)?.getTime() ?? now;
    if (modified > now - RECOVERY_GRACE_MS) return;
    const status = yield* input.execute({
      operation: "ForkWorktreePool.recoverSlots",
      cwd: slot,
      args: ["status", "--porcelain", "--ignore-submodules=none"],
      appendTruncationMarker: true,
    });
    if (status.stdout.trim() !== "") return;
    yield* input.execute({
      operation: "ForkWorktreePool.recoverSlots",
      cwd: slot,
      args: ["checkout", "--detach", "--quiet"],
    });
    yield* fs.writeFileString(path.join(record.value, FREE_MARKER), "");
    yield* Effect.logInfo("worktree pool freed an unused slot", { slot });
  });
  for (const root of input.roots) {
    for (const project of yield* fs.readDirectory(root).pipe(Effect.orElseSucceed(() => []))) {
      for (let number = 1; number <= SLOTS; number++) {
        const slot = path.join(root, project, String(number));
        yield* recover(slot).pipe(
          Effect.catch((error) =>
            Effect.logWarning("worktree pool could not check a slot", { slot, error }),
          ),
        );
      }
    }
  }
});

/**
 * Points threads that used a given-back slot at a new, missing folder beside it, so they no
 * longer share the slot with its next thread, then marks the slot free. Resuming one recreates
 * its worktree there. A thread that could not be moved keeps the slot claimed, for recovery.
 */
export const moveThreadsOffSlot = Effect.fn("ForkWorktreePool.moveThreadsOffSlot")(function* <
  E,
>(input: {
  readonly threads: ReadonlyArray<{
    readonly id: ThreadId;
    readonly worktreePath: string | null;
  }>;
  readonly slot: string;
  readonly branch: string | null;
  readonly dispatch: (command: OrchestrationV2ServerCommand) => Effect.Effect<unknown, E>;
}) {
  const moving = input.threads.filter((thread) => thread.worktreePath !== null);
  const free = markFree(input.slot).pipe(
    Effect.catch((error) =>
      Effect.logWarning("worktree pool could not mark a slot free", { slot: input.slot, error }),
    ),
  );
  if (moving.length === 0) {
    yield* free;
    return null;
  }
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  // Named like a one-off worktree: the branch, cut to 23 bytes, and a random suffix.
  let prefix = "";
  for (const character of (input.branch ?? "thread").replace(/\//g, "-")) {
    if (Buffer.byteLength(prefix + character) > 23) break;
    prefix += character;
  }
  let target: string;
  do {
    const suffix = (yield* randomUuidV4).replace(/-/g, "").slice(0, 16);
    target = path.join(path.dirname(input.slot), `${prefix}-${suffix}`);
  } while (yield* fs.exists(target).pipe(Effect.orElseSucceed(() => true)));
  let allMoved = true;
  for (const thread of moving) {
    yield* input
      .dispatch({
        type: "thread.metadata.update",
        commandId: CommandId.make(yield* randomUuidV4),
        threadId: thread.id,
        worktreePath: target,
        expectedWorktreePath: thread.worktreePath!,
      })
      .pipe(
        Effect.catch((cause) => {
          allMoved = false;
          return Effect.logWarning("could not move a thread off its worktree slot", {
            threadId: thread.id,
            cause,
          });
        }),
      );
  }
  if (allMoved) yield* free;
  return target;
});

/** The pool's hooks in the git driver, bound to the driver's file system and git. */
export const forDriver = (fileSystem: FileSystem.FileSystem, path: Path.Path, execute: Execute) => {
  const provide = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
    );
  return {
    claim: (projectDir: string, commonDir: string | null) =>
      commonDir === null ? Effect.succeed(null) : provide(claimSlot({ projectDir, commonDir })),
    checkOut: <E, R>(
      slot: { readonly path: string; readonly reused: boolean },
      ref: string,
      addWorktree: Effect.Effect<unknown, E, R>,
    ) =>
      provide(
        checkOutSlot({ operation: "GitVcsDriver.createWorktree", slot, ref, execute, addWorktree }),
      ),
    isSlot: (roots: ReadonlyArray<string>, target: string) => provide(isSlot(roots, target)),
  };
};
