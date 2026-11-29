import { GitCommandError } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schedule from "effect/Schedule";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import { removeEmptyDirectory } from "../vcs/removeEmptyDirectory.ts";
import { removeLinkedWorktree } from "../vcs/worktreeRemoval.ts";

// Tries after the first. At the default wait they span about eight seconds.
const RETRIES = 5;
const DEFAULT_WAIT = Schedule.exponential("250 millis");
const LEFT_SHOWN = 10;
const isGitCommandError = Schema.is(GitCommandError);

export interface RemoveWorktreeInput<A, E, R> {
  readonly operation: string;
  /** Any checkout of the repository that owns the worktree. */
  readonly cwd: string;
  readonly worktreePath: string;
  readonly force: boolean;
  readonly execute: GitVcsDriver.GitVcsDriver["Service"]["execute"];
  readonly run: (args: ReadonlyArray<string>, cwd: string) => Effect.Effect<A, E, R>;
  /** Folders that hold worktrees, such as `~/.t3/worktrees`. */
  readonly worktreesRoots: ReadonlyArray<string>;
  /** The wait between tries. */
  readonly wait?: Schedule.Schedule<unknown>;
}

/**
 * Removes a worktree inside `worktreesRoots`, folder and git record. A delete that stops partway
 * is tried again without upstream's checks, which already passed. Elsewhere upstream's removal
 * runs unchanged. See FORK.md, "Removing worktrees completely".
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
    // A missing folder resolves through its nearest existing parent, as git does.
    const realLocation = (target: string): Effect.Effect<string> =>
      fs.realPath(target).pipe(
        Effect.catch(() => {
          const parent = path.dirname(target);
          return parent === target
            ? Effect.succeed(target)
            : realLocation(parent).pipe(
                Effect.map((real) => path.join(real, path.basename(target))),
              );
        }),
      );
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
        execute: input.execute,
        run: input.run,
      });
    if (root === undefined) return yield* upstreamRemoval(input.force);
    const commonDir = yield* input
      .execute({
        operation: input.operation,
        cwd: input.cwd,
        args: ["rev-parse", "--git-common-dir"],
      })
      .pipe(
        Effect.flatMap((result) => realLocation(path.resolve(input.cwd, result.stdout.trim()))),
        Effect.mapError((cause) => fail(`fatal: '${input.cwd}' is not a git repository`, cause)),
      );
    const recordsDir = path.join(commonDir, "worktrees");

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
    // A `.git` file still names the record git dropped when its delete stopped partway.
    const pointsIntoRecords = yield* fs.readFileString(path.join(worktreePath, ".git")).pipe(
      Effect.flatMap((text) => {
        const gitdir = /^gitdir: (.+)$/m.exec(text)?.[1];
        return gitdir === undefined
          ? Effect.succeed(false)
          : realLocation(path.dirname(path.resolve(worktreePath, gitdir.trim()))).pipe(
              Effect.map((parent) => parent === recordsDir),
            );
      }),
      Effect.orElseSucceed(() => false),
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
    const dropRecord = Effect.fnUntraced(function* (adminDir: string) {
      if (yield* fs.exists(path.join(adminDir, "locked")).pipe(Effect.orElseSucceed(() => true)))
        return yield* fail(`fatal: git's record '${adminDir}' is locked; unlock it first`);
      yield* fs
        .remove(adminDir, { recursive: true, force: true })
        .pipe(
          Effect.mapError((cause) => fail(`failed to delete git's record '${adminDir}'`, cause)),
        );
    });
    // Lets git tidy its records; it also gives the caller the result of a git command.
    const prune = input.run([`--git-dir=${commonDir}`, "worktree", "prune"], commonDir);
    const deleteLeftovers = fs.remove(worktreePath, { recursive: true, force: true }).pipe(
      Effect.andThen(fs.exists(worktreePath)),
      Effect.flatMap((left) => (left ? Effect.fail(fail("files appeared")) : Effect.void)),
      Effect.retry({ schedule: wait, times: RETRIES }),
      Effect.catch((cause) => Effect.flatMap(deleteFailure(cause), Effect.fail)),
    );

    let result: A;
    if (folderExists && Option.isSome(record) && gitEntry !== null) {
      const adminDir = record.value;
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
        // Like git, give up the record once deleting began, so a later removal finishes the folder.
        Effect.catchIf(isDeleteFailure, (error) =>
          Effect.gen(function* () {
            const dropped = yield* dropRecord(adminDir).pipe(Effect.isSuccess);
            return yield* Effect.flatMap(
              deleteFailure(
                error,
                dropped ? ". Git no longer lists it; removing it again finishes the folder" : "",
              ),
              Effect.fail,
            );
          }),
        ),
      );
    } else if (folderExists && gitEntry === "Directory" && Option.isNone(record)) {
      return yield* fail(
        `fatal: '${worktreePath}' is a main checkout or a clone, not a linked worktree`,
      );
    } else if (
      folderExists &&
      (Option.isSome(record) || (gitEntry === "File" && pointsIntoRecords))
    ) {
      yield* deleteLeftovers;
      if (Option.isSome(record)) yield* dropRecord(record.value);
      result = yield* prune;
    } else if (folderExists) {
      return yield* fail(`fatal: '${worktreePath}' is not a working tree of this repository`);
    } else {
      if (Option.isSome(record)) yield* dropRecord(record.value);
      result = yield* prune;
    }

    const parent = path.dirname(worktreePath);
    if (inside(root, parent)) {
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
