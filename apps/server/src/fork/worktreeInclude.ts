// oxlint-disable effecttsgo/node-builtin-import -- needs lstat (for dangling symlinks) and cp with verbatimSymlinks
import * as NodeFSP from "node:fs/promises";

import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";

import * as CheckoutCloner from "../vcs/CheckoutCloner.ts";
import type * as GitVcsDriver from "../vcs/GitVcsDriver.ts";

class WorktreeIncludeCopyError extends Schema.TaggedError<
  WorktreeIncludeCopyError,
  { readonly brand: unique symbol }
>()("WorktreeIncludeCopyError", {
  cause: Schema.Defect(),
}) {}

const isCopyError = Schema.is(WorktreeIncludeCopyError);

const INCLUDE_FILE_NAME = ".worktreeinclude";
const MAX_LIST_BYTES = 1024 * 1024;

type Execute = GitVcsDriver.GitVcsDriver["Service"]["execute"];
type Cloner =
  | ((
      source: string,
      destination: string,
    ) => Effect.Effect<void, CheckoutCloner.CheckoutCloneError>)
  | undefined;

export type IncludeRule =
  | { readonly kind: "name"; readonly pattern: RegExp; readonly negated: boolean }
  | {
      readonly kind: "root";
      readonly segments: ReadonlyArray<RegExp>;
      readonly negated: boolean;
    };

export interface ParsedInclude {
  readonly rules: ReadonlyArray<IncludeRule>;
  readonly unsupported: ReadonlyArray<string>;
}

const compileSegment = (segment: string): RegExp => {
  const escaped = segment.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", "[^/]*");
  return new RegExp(`^${escaped}$`);
};

/** Parses a `.worktreeinclude` file in the supported subset of gitignore syntax. */
export const parseInclude = (text: string): ParsedInclude => {
  const rules: Array<IncludeRule> = [];
  const unsupported: Array<string> = [];

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) continue;

    let pattern = line;
    const negated = pattern.startsWith("!");
    if (negated) pattern = pattern.slice(1);

    const hadLeadingGlobstar = pattern.startsWith("**/");
    if (hadLeadingGlobstar) pattern = pattern.slice(3);

    const hadLeadingSlash = pattern.startsWith("/");
    if (hadLeadingSlash) pattern = pattern.slice(1);

    if (pattern.endsWith("/")) pattern = pattern.slice(0, -1);

    if (
      pattern === "" ||
      pattern.includes("?") ||
      pattern.includes("[") ||
      pattern.includes("\\") ||
      pattern.includes("**") ||
      (hadLeadingGlobstar && (hadLeadingSlash || pattern.includes("/")))
    ) {
      unsupported.push(line);
      continue;
    }

    const segments = pattern.split("/");
    if (segments.some((segment) => segment === "")) {
      unsupported.push(line);
      continue;
    }

    if (hadLeadingSlash || segments.length > 1) {
      rules.push({
        kind: "root",
        segments: segments.map(compileSegment),
        negated,
      });
    } else {
      rules.push({
        kind: "name",
        pattern: compileSegment(segments[0]!),
        negated,
      });
    }
  }

  return { rules, unsupported };
};

/** Whether a candidate relative path (using `/` separators) is included by `rules`. */
export const isIncluded = (rules: ReadonlyArray<IncludeRule>, candidate: string): boolean => {
  const normalized = candidate.endsWith("/") ? candidate.slice(0, -1) : candidate;
  if (normalized === "") return false;
  const candidateSegments = normalized.split("/");
  let included = false;

  for (const rule of rules) {
    const matched =
      rule.kind === "name"
        ? candidateSegments.some((segment) => rule.pattern.test(segment))
        : candidateSegments.length >= rule.segments.length &&
          rule.segments.every((pattern, index) => pattern.test(candidateSegments[index]!));
    if (matched) included = !rule.negated;
  }

  return included;
};

const pathExists = (target: string) =>
  Effect.tryPromise({
    try: () =>
      NodeFSP.lstat(target).then(
        () => true,
        (error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
          throw error;
        },
      ),
    catch: (cause) => new WorktreeIncludeCopyError({ cause }),
  });

const copyCandidate = Effect.fnUntraced(function* (
  source: string,
  destination: string,
  clone: Cloner,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  if (yield* pathExists(destination)) return false;
  yield* fileSystem.makeDirectory(path.dirname(destination), { recursive: true });

  let cloned = false;
  if (clone !== undefined) {
    cloned = yield* clone(source, destination).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );
  }
  if (!cloned) {
    yield* Effect.tryPromise({
      try: () =>
        NodeFSP.cp(source, destination, {
          recursive: true,
          verbatimSymlinks: true,
        }),
      catch: (cause) => new WorktreeIncludeCopyError({ cause }),
    }).pipe(
      Effect.tapError(() =>
        Effect.tryPromise({
          try: () => NodeFSP.rm(destination, { recursive: true, force: true }),
          catch: (cause) => new WorktreeIncludeCopyError({ cause }),
        }).pipe(Effect.ignore),
      ),
    );
  }
  return true;
});

const mtimeOf = (target: string) =>
  Effect.tryPromise({
    try: () =>
      NodeFSP.stat(target).then(
        (info) => info.mtimeMs,
        (error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
          throw error;
        },
      ),
    catch: (cause) => new WorktreeIncludeCopyError({ cause }),
  });

/**
 * A reused worktree keeps its old `node_modules`, so it is replaced when the main checkout's
 * install is newer than the worktree's (by `node_modules/.modules.yaml`) or the worktree has none.
 */
const nodeModulesStale = Effect.fnUntraced(function* (mainCheckout: string, worktree: string) {
  const path = yield* Path.Path;
  const source = yield* mtimeOf(path.join(mainCheckout, "node_modules", ".modules.yaml"));
  if (source === null) return false;
  const destination = yield* mtimeOf(path.join(worktree, "node_modules", ".modules.yaml"));
  return destination === null || source > destination;
});

const findMainCheckout = Effect.fnUntraced(function* (worktreePath: string) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const dotGit = yield* fileSystem
    .readFileString(path.join(worktreePath, ".git"))
    .pipe(Effect.option);
  if (Option.isNone(dotGit)) return null;
  const gitdir = dotGit.value.match(/^gitdir: (.+)$/m)?.[1]?.trim();
  if (gitdir === undefined || gitdir === "") return null;
  const record = path.resolve(worktreePath, gitdir);
  const commondirText = yield* fileSystem
    .readFileString(path.join(record, "commondir"))
    .pipe(Effect.option);
  if (Option.isNone(commondirText)) return null;
  const commondirValue = commondirText.value.trim();
  if (commondirValue === "") return null;
  const commonDir = path.resolve(record, commondirValue);
  if (path.basename(commonDir) !== ".git") return null;
  return path.dirname(commonDir);
});

/** Copies gitignored paths listed in the main checkout's `.worktreeinclude` into `worktreePath`. */
export const copyIncluded = Effect.fn("WorktreeInclude.copyIncluded")(function* (input: {
  readonly execute: Execute;
  readonly clone: Cloner;
  readonly worktreePath: string;
}): Effect.fn.Return<void, never, FileSystem.FileSystem | Path.Path> {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  yield* Effect.gen(function* () {
    const realWorktreePath = yield* fileSystem
      .realPath(input.worktreePath)
      .pipe(Effect.orElseSucceed(() => input.worktreePath));
    const mainCheckout = yield* findMainCheckout(realWorktreePath);
    if (mainCheckout === null) return;

    const realMainCheckout = yield* fileSystem
      .realPath(mainCheckout)
      .pipe(Effect.orElseSucceed(() => mainCheckout));
    if (realMainCheckout === realWorktreePath) return;

    const includeFile = path.join(mainCheckout, INCLUDE_FILE_NAME);
    const content = yield* fileSystem.readFileString(includeFile).pipe(Effect.option);
    if (Option.isNone(content)) return;

    const parsed = parseInclude(content.value);
    if (parsed.unsupported.length > 0) {
      yield* Effect.logWarning("worktree include: unsupported lines were skipped", {
        file: includeFile,
        lines: parsed.unsupported,
      });
    }
    if (!parsed.rules.some((rule) => !rule.negated)) return;

    const listed = yield* input
      .execute({
        operation: "WorktreeInclude.listIgnored",
        cwd: mainCheckout,
        args: [
          "-c",
          "core.fsmonitor=false",
          "ls-files",
          "--others",
          "--ignored",
          "--exclude-standard",
          "--directory",
          "--no-empty-directory",
          "-z",
        ],
        maxOutputBytes: MAX_LIST_BYTES,
        appendTruncationMarker: true,
        allowNonZeroExit: true,
        timeoutMs: 30_000,
      })
      .pipe(Effect.result);

    if (Result.isFailure(listed)) {
      yield* Effect.logWarning(
        "worktree include: could not list ignored files; nothing was copied",
        {
          worktreePath: input.worktreePath,
          cause: listed.failure,
        },
      );
      return;
    }

    const listResult = listed.success;
    if (listResult.exitCode !== 0 || listResult.stdoutTruncated) {
      yield* Effect.logWarning(
        "worktree include: could not list ignored files; nothing was copied",
        {
          worktreePath: input.worktreePath,
          cause: listResult.stdoutTruncated
            ? "git ls-files output was truncated"
            : listResult.stderr.trim() || `git ls-files exited with code ${listResult.exitCode}`,
        },
      );
      return;
    }

    const kept = listResult.stdout
      .split("\0")
      .filter((entry) => entry !== "")
      .map((entry) => (entry.endsWith("/") ? entry.slice(0, -1) : entry))
      .filter((candidate) => isIncluded(parsed.rules, candidate));

    const refreshNodeModules =
      kept.includes("node_modules") &&
      (yield* nodeModulesStale(mainCheckout, input.worktreePath).pipe(
        Effect.orElseSucceed(() => false),
      ));

    const copied: Array<string> = [];
    for (const candidate of kept) {
      const segments = candidate.split("/");
      const source = path.join(mainCheckout, ...segments);
      const destination = path.join(input.worktreePath, ...segments);
      // Workspace packages' `node_modules` link into the root one, so they are replaced with it.
      const replace = refreshNodeModules && segments.at(-1) === "node_modules";
      const didCopy = yield* (
        replace
          ? Effect.tryPromise({
              try: () => NodeFSP.rm(destination, { recursive: true, force: true }),
              catch: (cause) => new WorktreeIncludeCopyError({ cause }),
            })
          : Effect.void
      ).pipe(
        Effect.andThen(copyCandidate(source, destination, input.clone)),
        Effect.catchCause((cause) => {
          if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt;
          const squashed = Cause.squash(cause);
          return Effect.logWarning("worktree include: could not copy a listed path", {
            source,
            destination,
            cause: isCopyError(squashed) ? squashed.cause : squashed,
          }).pipe(Effect.as(false));
        }),
      );
      if (didCopy) copied.push(candidate);
    }

    if (copied.length === 0) return;

    // A copied path may be ignored only in the main checkout's working `.gitignore`, not on the
    // worktree's checked-out ref; remove any that git now sees as untracked so status stays clean.
    const verified = yield* input
      .execute({
        operation: "WorktreeInclude.verifyIgnored",
        cwd: input.worktreePath,
        args: [
          "--literal-pathspecs",
          "-c",
          "core.fsmonitor=false",
          "ls-files",
          "--others",
          "--exclude-standard",
          "--directory",
          "--no-empty-directory",
          "-z",
          "--",
          ...copied,
        ],
        maxOutputBytes: MAX_LIST_BYTES,
        appendTruncationMarker: true,
        allowNonZeroExit: true,
        timeoutMs: 30_000,
      })
      .pipe(Effect.result);

    if (Result.isFailure(verified)) {
      yield* Effect.logWarning("worktree include: could not verify copied paths are ignored", {
        worktreePath: input.worktreePath,
        cause: verified.failure,
      });
      return;
    }

    const verifyResult = verified.success;
    if (verifyResult.exitCode !== 0 || verifyResult.stdoutTruncated) {
      yield* Effect.logWarning("worktree include: could not verify copied paths are ignored", {
        worktreePath: input.worktreePath,
        cause: verifyResult.stdoutTruncated
          ? "git ls-files output was truncated"
          : verifyResult.stderr.trim() || `git ls-files exited with code ${verifyResult.exitCode}`,
      });
      return;
    }

    const untracked = verifyResult.stdout
      .split("\0")
      .filter((entry) => entry !== "")
      .map((entry) => (entry.endsWith("/") ? entry.slice(0, -1) : entry))
      .filter((relativePath) =>
        copied.some(
          (candidate) => relativePath === candidate || relativePath.startsWith(`${candidate}/`),
        ),
      );

    if (untracked.length > 0) {
      for (const relativePath of untracked) {
        const destination = path.join(input.worktreePath, ...relativePath.split("/"));
        yield* Effect.tryPromise({
          try: () => NodeFSP.rm(destination, { recursive: true, force: true }),
          catch: (cause) => new WorktreeIncludeCopyError({ cause }),
        }).pipe(Effect.ignore);
      }
      yield* Effect.logWarning(
        "worktree include: removed copied paths that are not ignored in the worktree",
        {
          worktreePath: input.worktreePath,
          paths: untracked,
        },
      );
    }
  }).pipe(
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.interrupt
        : Effect.logWarning("worktree include failed", {
            worktreePath: input.worktreePath,
            cause: Cause.squash(cause),
          }),
    ),
  );
});

/** The include-file hook in the git driver, bound to the driver's file system, git and cloner. */
export const forDriver = Effect.fn("WorktreeInclude.forDriver")(function* (
  fileSystem: FileSystem.FileSystem,
  path: Path.Path,
  execute: Execute,
) {
  const clone = yield* CheckoutCloner.CheckoutCloner;
  const provide = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    effect.pipe(
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
    );
  return {
    copyInto: (worktreePath: string) => provide(copyIncluded({ execute, clone, worktreePath })),
  };
});
