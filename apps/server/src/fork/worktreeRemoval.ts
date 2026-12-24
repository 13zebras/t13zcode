import { GitCommandError } from "@t3tools/contracts/git";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import type * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import { removeEmptyDirectory } from "../vcs/removeEmptyDirectory.ts";
import { removeLinkedWorktree } from "../vcs/worktreeRemoval.ts";

// Tries after the first. At the default wait they span about eight seconds.
const RETRIES = 5;
const DEFAULT_WAIT = Schedule.exponential("250 millis");
const LEFT_SHOWN = 10;
const isGitCommandError = Schema.is(GitCommandError);

/** A missing folder resolves through its nearest existing parent, as git does. */
const realLocation: (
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

/**
 * A folder whose `.git` file names a record under `recordsDir` that no longer exists: what a
 * removal leaves when git dropped its record and the delete stopped partway.
 */
export const isRecordGoneLeftover = Effect.fn("ForkWorktreeRemoval.isRecordGoneLeftover")(
  function* (worktreePath: string, recordsDir: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const text = yield* fs.readFileString(path.join(worktreePath, ".git")).pipe(Effect.option);
    const gitdir = Option.getOrUndefined(text)
      ?.match(/^gitdir: (.+)$/m)?.[1]
      ?.trim();
    if (gitdir === undefined) return false;
    const record = path.resolve(worktreePath, gitdir);
    if ((yield* realLocation(path.dirname(record))) !== (yield* realLocation(recordsDir)))
      return false;
    return !(yield* fs.exists(record).pipe(Effect.orElseSucceed(() => true)));
  },
);

/** The script command that removes one worktree, named in refusals that only force overrides. */
const scriptCommand = (repo: string, worktreePath: string, path: Path.Path) =>
  `node scripts/fork/removeWorktrees.ts --repo '${repo}' --worktrees '${path.dirname(worktreePath)}' --path '${worktreePath}' --yes --force`;

export interface RemoveWorktreeInput<A, E, R> {
  readonly operation: string;
  /** Any checkout of the repository that owns the worktree. */
  readonly cwd: string;
  readonly worktreePath: string;
  readonly force: boolean;
  /** Upstream's option: untracked files do not refuse the removal. */
  readonly allowUntracked?: boolean;
  readonly execute: GitVcsDriver.GitVcsDriver["Service"]["execute"];
  readonly run: (args: ReadonlyArray<string>, cwd: string) => Effect.Effect<A, E, R>;
  /** Folders that hold worktrees, such as `~/.t3/worktrees`. */
  readonly worktreesRoots: ReadonlyArray<string>;
  /** The wait between tries. */
  readonly wait?: Schedule.Schedule<unknown>;
}

/**
 * Removes a worktree inside `worktreesRoots`, folder and git record. A delete that stops partway
 * is tried again without upstream's checks, which already passed. It is never more eager than
 * upstream: what upstream refuses without force, this refuses too. See fork/FORK.md, "Removing
 * worktrees completely".
 */
export const removeWorktreeCompletely = Effect.fn("ForkWorktreeRemoval.removeWorktreeCompletely")(
  function* <A, E, R>(input: RemoveWorktreeInput<A, E, R>) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const wait = input.wait ?? DEFAULT_WAIT;
    const fail = (detail: string, cause?: unknown) =>
      new GitCommandError({
        operation: input.operation,
        command: "git worktree remove",
        cwd: input.cwd,
        detail,
        ...(cause === undefined ? {} : { cause }),
      });
    const inside = (parent: string, child: string) => {
      const relative = path.relative(parent, child);
      return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
    };

    const worktreePath = yield* realLocation(path.resolve(input.cwd, input.worktreePath));
    const roots = yield* Effect.forEach(input.worktreesRoots, (root) =>
      realLocation(path.resolve(root)),
    );
    const root = roots.find((candidate) => inside(candidate, worktreePath));
    const upstreamRemoval = (force: boolean) =>
      removeLinkedWorktree({
        operation: input.operation,
        cwd: input.cwd,
        worktreePath,
        force,
        allowUntracked: input.allowUntracked === true,
        execute: input.execute,
        run: input.run,
      });
    if (root === undefined) return yield* upstreamRemoval(input.force);
    const commonDirFrom = (cwd: string) =>
      input
        .execute({ operation: input.operation, cwd, args: ["rev-parse", "--git-common-dir"] })
        .pipe(Effect.flatMap((result) => realLocation(path.resolve(cwd, result.stdout.trim()))));
    // `safe.bareRepository=explicit` stops git discovering a bare repository from its own folder,
    // as upstream's removal notes, so then the worktree names it and the folder must be it.
    const commonDir = yield* commonDirFrom(input.cwd).pipe(
      Effect.catch((cause) =>
        Effect.all([commonDirFrom(worktreePath), realLocation(path.resolve(input.cwd))]).pipe(
          Effect.flatMap(([fromWorktree, cwd]) =>
            cwd === fromWorktree ? Effect.succeed(fromWorktree) : Effect.fail(cause),
          ),
          Effect.mapError(() => cause),
        ),
      ),
      Effect.mapError((cause) => fail(`fatal: '${input.cwd}' is not a git repository`, cause)),
    );
    const recordsDir = path.join(commonDir, "worktrees");
    const repo = path.basename(commonDir) === ".git" ? path.dirname(commonDir) : commonDir;

    // Git's record of a worktree is the folder under `worktrees/` whose `gitdir` points at it.
    let record = Option.none<string>();
    for (const name of yield* fs.readDirectory(recordsDir).pipe(Effect.orElseSucceed(() => []))) {
      const adminDir = path.join(recordsDir, name);
      const pointsHere = yield* fs.readFileString(path.join(adminDir, "gitdir")).pipe(
        Effect.flatMap((gitdir) =>
          realLocation(path.dirname(path.resolve(adminDir, gitdir.trim()))),
        ),
        Effect.map((target) => target === worktreePath),
        Effect.orElseSucceed(() => false),
      );
      if (pointsHere) record = Option.some(adminDir);
    }
    const folderExists = yield* fs.exists(worktreePath).pipe(Effect.orElseSucceed(() => true));
    const gitEntry = yield* fs.stat(path.join(worktreePath, ".git")).pipe(
      Effect.map((info) => info.type),
      Effect.orElseSucceed(() => null),
    );

    // Helpers below share the removal's span.
    const listLeft = Effect.fnUntraced(function* (folder: string) {
      const left: string[] = [];
      let more = 0;
      const walk: (dir: string) => Effect.Effect<void> = Effect.fnUntraced(function* (dir) {
        for (const name of yield* fs.readDirectory(dir).pipe(Effect.orElseSucceed(() => []))) {
          const entry = path.join(dir, name);
          const isDirectory = yield* fs.stat(entry).pipe(
            Effect.map((info) => info.type === "Directory"),
            Effect.orElseSucceed(() => false),
          );
          const nested = isDirectory
            ? (yield* fs.readDirectory(entry).pipe(Effect.orElseSucceed(() => []))).length > 0
            : false;
          if (nested) yield* walk(entry);
          else if (left.length < LEFT_SHOWN) left.push(path.relative(folder, entry));
          else more++;
        }
      });
      yield* walk(folder);
      return left.length === 0
        ? "an empty folder"
        : `${left.join(", ")}${more > 0 ? ` (+${more} more)` : ""}`;
    });
    const deleteFailure = (cause: unknown, note = "") =>
      listLeft(worktreePath).pipe(
        Effect.map((left) =>
          fail(
            `failed to delete '${worktreePath}' after ${RETRIES + 1} tries; still there: ${left}${note}`,
            cause,
          ),
        ),
      );
    const refuseIfLocked = Effect.fnUntraced(function* (adminDir: string) {
      if (yield* fs.exists(path.join(adminDir, "locked")).pipe(Effect.orElseSucceed(() => true)))
        return yield* fail(`fatal: git's record '${adminDir}' is locked; unlock it first`);
    });
    const dropRecord = Effect.fnUntraced(function* (adminDir: string) {
      yield* refuseIfLocked(adminDir);
      yield* fs
        .remove(adminDir, { recursive: true, force: true })
        .pipe(
          Effect.mapError((cause) => fail(`failed to delete git's record '${adminDir}'`, cause)),
        );
    });
    // Without a usable record git can't tell what the folder holds, so it counts as changed.
    const refuseUnlessForced = (what: string) =>
      input.force
        ? Effect.void
        : Effect.fail(
            fail(
              `fatal: '${worktreePath}' ${what}, so git can't tell whether it holds uncommitted work; remove it with force, or run: ${scriptCommand(repo, worktreePath, path)}`,
            ),
          );
    // Lets git tidy its records; it also gives the caller the result of a git command.
    const prune = input.run([`--git-dir=${commonDir}`, "worktree", "prune"], commonDir);
    const deleteLeftovers = fs.remove(worktreePath, { recursive: true, force: true }).pipe(
      Effect.andThen(fs.exists(worktreePath)),
      Effect.flatMap((left) => (left ? Effect.fail(fail("files appeared")) : Effect.void)),
      Effect.retry({ schedule: wait, times: RETRIES }),
      Effect.catch((cause) => Effect.flatMap(deleteFailure(cause), Effect.fail)),
    );

    let result: A;
    if (!folderExists) {
      if (Option.isSome(record)) yield* dropRecord(record.value);
      result = yield* prune;
    } else if (Option.isSome(record) && gitEntry !== null) {
      const isDeleteFailure = (error: unknown) =>
        isGitCommandError(error) &&
        error.command === "git worktree remove" &&
        error.detail.startsWith("fatal: failed to delete '");
      let deleting = false;
      result = yield* Effect.suspend(() => upstreamRemoval(input.force || deleting)).pipe(
        Effect.tapError((error) =>
          Effect.sync(() => {
            if (isDeleteFailure(error)) deleting = true;
          }),
        ),
        Effect.retry({ schedule: wait, times: RETRIES, while: isDeleteFailure }),
        // Upstream keeps the record and `.git`, so git still lists what is left.
        Effect.catchIf(isDeleteFailure, (error) =>
          Effect.flatMap(
            deleteFailure(
              error,
              `. Git still lists it, with the deleted files as changes, so only a forced removal finishes it: remove it with force, or run: ${scriptCommand(repo, worktreePath, path)}`,
            ),
            Effect.fail,
          ),
        ),
      );
    } else if (Option.isSome(record)) {
      yield* refuseIfLocked(record.value);
      yield* refuseUnlessForced("is listed by git but has no .git");
      yield* deleteLeftovers;
      yield* dropRecord(record.value);
      result = yield* prune;
    } else if (gitEntry === "Directory") {
      return yield* fail(
        `fatal: '${worktreePath}' is a main checkout or a clone, not a linked worktree`,
      );
    } else if (yield* isRecordGoneLeftover(worktreePath, recordsDir)) {
      yield* refuseUnlessForced(
        "is a worktree folder whose git record is gone (a removal that stopped partway leaves one)",
      );
      yield* deleteLeftovers;
      result = yield* prune;
    } else {
      return yield* fail(`fatal: '${worktreePath}' is not a working tree of this repository`);
    }

    // Only the project's folder under the worktrees folder: a task folder's own subfolders stay,
    // because upstream's rollback links the repository back into them.
    const parent = path.dirname(worktreePath);
    if (path.dirname(parent) === root) {
      yield* Effect.gen(function* () {
        const names = yield* fs.readDirectory(parent);
        if (!names.every((name) => name === ".DS_Store")) return;
        yield* fs.remove(path.join(parent, ".DS_Store"), { force: true });
        yield* removeEmptyDirectory(parent);
      }).pipe(
        Effect.catch((error) =>
          Effect.logWarning("could not remove the empty worktrees folder", { parent, error }),
        ),
      );
    }
    return result;
  },
);

/** Runs git without the server's driver, for the command line and tests. */
export const makeGitExecute = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const execute: GitVcsDriver.GitVcsDriver["Service"]["execute"] = (input) =>
    Effect.scoped(
      Effect.gen(function* () {
        const child = yield* spawner.spawn(
          ChildProcess.make("git", [...input.args], {
            cwd: input.cwd,
            ...(input.env === undefined ? {} : { env: input.env, extendEnv: true }),
          }),
        );
        const [stdout, stderr, exitCode] = yield* Effect.all(
          [
            Stream.mkString(Stream.decodeText(child.stdout)),
            Stream.mkString(Stream.decodeText(child.stderr)),
            child.exitCode,
          ],
          { concurrency: "unbounded" },
        );
        if (exitCode !== 0 && input.allowNonZeroExit !== true)
          return yield* new GitCommandError({
            operation: input.operation,
            command: `git ${input.args.join(" ")}`,
            cwd: input.cwd,
            exitCode,
            detail: stderr.trim().split(/\r?\n/)[0] || "git failed",
          });
        return { exitCode, stdout, stderr, stdoutTruncated: false, stderrTruncated: false };
      }),
    ).pipe(
      Effect.catchTags({
        PlatformError: (cause) =>
          Effect.fail(
            new GitCommandError({
              operation: input.operation,
              command: `git ${input.args.join(" ")}`,
              cwd: input.cwd,
              detail: "could not run git",
              cause,
            }),
          ),
      }),
    );
  return execute;
});
