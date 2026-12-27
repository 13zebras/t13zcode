import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Scope from "effect/Scope";

import type { AntigravityAuthConfig } from "../provider/antigravityAuthSupport.ts";

const UNSAFE_PERMISSION_PATH = /[)\r\n\0]/;
const GITDIR_LINE = /^gitdir:\s*(.+)$/m;
const DARWIN_USER_TEMP_DIR_PATTERN = /^(\/(?:private\/)?var\/folders\/[^/]+\/[^/]+)\/T\/?$/;
const MAX_ANCESTOR_STEPS = 64;

/**
 * Keys in `~/.gemini/antigravity-cli/settings.json` that belong to t13z Code's per-instance or
 * per-thread ACP state rather than shared user agent settings.
 */
const EXCLUDED_USER_CLI_SETTINGS_KEYS: ReadonlySet<string> = new Set([
  "auth",
  "gcp",
  "model",
  "toolPermission",
]);

const PERMISSION_RULE_KEYS = ["allow", "deny", "ask"] as const;

const SENSITIVE_HOME_SEGMENTS: ReadonlyArray<ReadonlyArray<string>> = [
  [".ssh"],
  [".aws"],
  [".gnupg"],
  [".config"],
  [".t13z"],
  [".t3"],
  [".gemini"],
  [".claude"],
  [".codex"],
  [".cursor"],
  ["Library", "Keychains"],
];

const HOME_TOOLCHAIN_ROOT_SEGMENTS: ReadonlyArray<ReadonlyArray<string>> = [
  [".local", "share", "pnpm"],
  [".local", "share", "fnm"],
  [".local", "share", "uv"],
  [".local", "share", "vite-plus"],
  [".vite-plus"],
  [".nvm"],
  [".volta"],
  [".fnm"],
  [".asdf"],
  [".nodenv"],
  [".bun"],
  [".cargo"],
  [".pyenv"],
  [".rbenv"],
  [".rustup"],
];

const TOOLCHAIN_DIR_ENV_KEYS = [
  "PNPM_HOME",
  "NVM_DIR",
  "VOLTA_HOME",
  "FNM_DIR",
  "ASDF_DATA_DIR",
  "BUN_INSTALL",
  "VP_HOME",
] as const;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFilesystemRoot(directory: string, path: Path.Path): boolean {
  return path.dirname(directory) === directory;
}

function isWithinDirectory(path: Path.Path, candidate: string, root: string): boolean {
  const relative = path.relative(root, candidate);
  return (
    relative === "" ||
    (!relative.startsWith("..") && !path.isAbsolute(relative) && relative !== "..")
  );
}

function isSafePermissionPath(target: string, path: Path.Path): boolean {
  if (!path.isAbsolute(target)) return false;
  const resolved = path.resolve(target);
  if (isFilesystemRoot(resolved, path)) return false;
  return !UNSAFE_PERMISSION_PATH.test(resolved);
}

function parseJsonRecordOrUndefined(text: string | undefined): Record<string, unknown> | undefined {
  if (text === undefined || text.trim() === "") return undefined;
  try {
    const parsed: unknown = JSON.parse(text);
    return isPlainRecord(parsed) ? { ...parsed } : undefined;
  } catch {
    return undefined;
  }
}

function parseJsonRecord(text: string | undefined): Record<string, unknown> {
  return parseJsonRecordOrUndefined(text) ?? {};
}

function dedupeStrings(lists: ReadonlyArray<ReadonlyArray<string>>): Array<string> {
  const seen = new Set<string>();
  const merged: Array<string> = [];
  for (const list of lists) {
    for (const entry of list) {
      if (!seen.has(entry)) {
        seen.add(entry);
        merged.push(entry);
      }
    }
  }
  return merged;
}

function extractStringArray(value: unknown): ReadonlyArray<string> | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((entry): entry is string => typeof entry === "string");
}

/**
 * Extracts general agent settings from `~/.gemini/antigravity-cli/settings.json`, omitting
 * instance-owned (`auth`, `gcp`) and ACP-managed (`model`, `toolPermission`) keys.
 */
export function extractSharedAntigravityUserSettings(
  text: string | undefined,
): Record<string, unknown> {
  const parsed = parseJsonRecord(text);
  for (const key of EXCLUDED_USER_CLI_SETTINGS_KEYS) {
    delete parsed[key];
  }
  return parsed;
}

/**
 * Layers shared `~/.gemini/antigravity-cli/settings.json` (minus instance/ACP keys),
 * profile settings, instance `auth`/`gcp`, and deduplicated sandbox `permissions.allow` rules.
 */
export function mergeAntigravitySessionSettings(input: {
  readonly userCliText?: string | undefined;
  readonly profileText?: string | undefined;
  readonly auth: AntigravityAuthConfig;
  readonly extraAllowRules?: ReadonlyArray<string>;
}): string {
  const sharedUser = extractSharedAntigravityUserSettings(input.userCliText);
  const profile = parseJsonRecord(input.profileText);
  const extraAllowRules = input.extraAllowRules ?? [];
  const next: Record<string, unknown> = { ...sharedUser, ...profile };

  next.auth = { type: input.auth.authMethod };
  const gcp = {
    ...(input.auth.gcpProject ? { project: input.auth.gcpProject } : {}),
    ...(input.auth.gcpLocation ? { location: input.auth.gcpLocation } : {}),
  };
  if (Object.keys(gcp).length > 0) {
    next.gcp = gcp;
  } else {
    delete next.gcp;
  }

  const sharedPermissions = isPlainRecord(sharedUser.permissions)
    ? sharedUser.permissions
    : undefined;
  const profilePermissions = isPlainRecord(profile.permissions) ? profile.permissions : undefined;

  if (sharedPermissions !== undefined || extraAllowRules.length > 0) {
    const mergedPermissions: Record<string, unknown> = {
      ...sharedPermissions,
      ...profilePermissions,
    };
    for (const key of PERMISSION_RULE_KEYS) {
      const sharedRules = extractStringArray(sharedPermissions?.[key]);
      const profileRules = extractStringArray(profilePermissions?.[key]);
      const extraRules = key === "allow" ? extraAllowRules : [];
      if (sharedRules !== undefined || profileRules !== undefined || extraRules.length > 0) {
        mergedPermissions[key] = dedupeStrings([sharedRules ?? [], profileRules ?? [], extraRules]);
      }
    }
    next.permissions = mergedPermissions;
  }

  return `${JSON.stringify(next)}\n`;
}

/**
 * Merges `auth` and `gcp` into existing `settings.json` content instead of overwriting other
 * keys (such as `permissions`). Optionally appends deduplicated `permissions.allow` rules.
 */
export function mergeAntigravityProfileSettings(
  existingText: string | undefined,
  auth: AntigravityAuthConfig,
  extraAllowRules: ReadonlyArray<string> = [],
): string {
  return mergeAntigravitySessionSettings({
    profileText: existingText,
    auth,
    extraAllowRules,
  });
}

interface GitDirectoryTopology {
  readonly repoRoot: string;
  readonly gitDir: string;
  readonly commonGitDir: string;
  readonly isWorktree: boolean;
  readonly mainCheckout: string | undefined;
}

const realPathOrResolved = Effect.fnUntraced(function* (
  fs: FileSystem.FileSystem,
  path: Path.Path,
  target: string,
) {
  const resolved = path.resolve(target);
  return yield* fs.realPath(resolved).pipe(Effect.orElseSucceed(() => resolved));
});

const resolveGitTopology = Effect.fn("antigravitySandbox.resolveGitTopology")(function* (
  directory: string,
): Effect.fn.Return<GitDirectoryTopology | undefined, never, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  // Relative `gitdir:` paths resolve against the real directory, not a symlinked cwd.
  let current = yield* realPathOrResolved(fs, path, directory);

  for (let step = 0; step < MAX_ANCESTOR_STEPS; step++) {
    const dotGit = path.join(current, ".git");
    const stat = yield* fs.stat(dotGit).pipe(Effect.option);
    if (Option.isSome(stat)) {
      if (stat.value.type === "Directory") {
        return {
          repoRoot: current,
          gitDir: dotGit,
          commonGitDir: dotGit,
          isWorktree: false,
          mainCheckout: current,
        };
      }
      if (stat.value.type === "File") {
        const raw = yield* fs.readFileString(dotGit).pipe(Effect.option);
        if (Option.isNone(raw)) return undefined;
        const match = GITDIR_LINE.exec(raw.value);
        const rawGitDir = match?.[1]?.trim();
        if (!rawGitDir) return undefined;
        const gitDir = yield* realPathOrResolved(fs, path, path.resolve(current, rawGitDir));
        const commonDirRaw = yield* fs
          .readFileString(path.join(gitDir, "commondir"))
          .pipe(Effect.option);
        const commonGitDir =
          Option.isSome(commonDirRaw) && commonDirRaw.value.trim().length > 0
            ? path.resolve(gitDir, commonDirRaw.value.trim())
            : gitDir;
        const commonExists = yield* fs.stat(commonGitDir).pipe(
          Effect.map((info) => info.type === "Directory"),
          Effect.orElseSucceed(() => false),
        );
        if (!commonExists) return undefined;
        const mainCheckout =
          path.basename(commonGitDir) === ".git" ? path.dirname(commonGitDir) : undefined;
        return {
          repoRoot: current,
          gitDir,
          commonGitDir,
          isWorktree: true,
          mainCheckout,
        };
      }
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return undefined;
});

const listSiblingWorktrees = Effect.fn("antigravitySandbox.listSiblingWorktrees")(function* (
  commonGitDir: string,
): Effect.fn.Return<ReadonlyArray<string>, never, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const worktreesMetaDir = path.join(commonGitDir, "worktrees");
  const entries = yield* fs
    .readDirectory(worktreesMetaDir)
    .pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []));
  const paths: Array<string> = [];
  for (const entry of entries.toSorted()) {
    const entryDir = path.join(worktreesMetaDir, entry);
    const gitdirFile = yield* fs.readFileString(path.join(entryDir, "gitdir")).pipe(Effect.option);
    if (Option.isNone(gitdirFile)) continue;
    const rawTarget = gitdirFile.value.trim();
    if (!rawTarget) continue;
    const resolvedGitFile = path.resolve(entryDir, rawTarget);
    const worktreeRoot = path.dirname(resolvedGitFile);
    const exists = yield* fs.stat(worktreeRoot).pipe(
      Effect.map((info) => info.type === "Directory"),
      Effect.orElseSucceed(() => false),
    );
    if (exists) paths.push(worktreeRoot);
  }
  return paths;
});

const isExistingDirectory = Effect.fnUntraced(function* (
  fs: FileSystem.FileSystem,
  target: string,
) {
  return yield* fs.stat(target).pipe(
    Effect.map((info) => info.type === "Directory"),
    Effect.orElseSucceed(() => false),
  );
});

const resolveToolchainReadPaths = Effect.fn("antigravitySandbox.resolveToolchainReadPaths")(
  function* (input: {
    readonly userHome?: string | undefined;
    readonly env?: NodeJS.ProcessEnv | undefined;
  }): Effect.fn.Return<ReadonlyArray<string>, never, FileSystem.FileSystem | Path.Path> {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    if (input.userHome === undefined || input.env === undefined) return [];

    const resolvedHome = path.resolve(input.userHome);
    const realHome = yield* realPathOrResolved(fs, path, resolvedHome);
    const homeVariants = resolvedHome === realHome ? [realHome] : [realHome, resolvedHome];
    const sensitiveRoots = homeVariants.flatMap((home) =>
      SENSITIVE_HOME_SEGMENTS.map((segments) => path.join(home, ...segments)),
    );
    const isSensitive = (candidate: string) =>
      sensitiveRoots.some((blocked) => isWithinDirectory(path, candidate, blocked));
    const isHomeRoot = (candidate: string) => homeVariants.includes(candidate);
    const isStrictlyInsideHome = (candidate: string) =>
      homeVariants.some((home) => candidate !== home && isWithinDirectory(path, candidate, home));

    const results = new Set<string>();
    const addIfExistingDir = Effect.fnUntraced(function* (candidate: string) {
      if (!isSafePermissionPath(candidate, path)) return;
      const resolved = path.resolve(candidate);
      if (isHomeRoot(resolved) || isSensitive(resolved)) return;
      if (!(yield* isExistingDirectory(fs, resolved))) return;
      const real = yield* realPathOrResolved(fs, path, resolved);
      if (isHomeRoot(real) || isSensitive(real)) return;
      if (isSafePermissionPath(real, path)) results.add(real);
      if (resolved !== real && isSafePermissionPath(resolved, path)) results.add(resolved);
    });

    const addMiseRoot = Effect.fnUntraced(function* (miseRoot: string) {
      yield* addIfExistingDir(path.join(miseRoot, "installs"));
      yield* addIfExistingDir(path.join(miseRoot, "shims"));
    });

    const rawPath = input.env.PATH ?? input.env.Path;
    if (typeof rawPath === "string" && rawPath.length > 0) {
      const miseRoots = homeVariants.map((home) => path.join(home, ".local", "share", "mise"));
      const knownRoots = homeVariants.flatMap((home) =>
        HOME_TOOLCHAIN_ROOT_SEGMENTS.map((segments) => path.join(home, ...segments)),
      );
      const pathDelimiter = path.sep === "\\" ? ";" : ":";
      for (const rawEntry of rawPath.split(pathDelimiter)) {
        const trimmed = rawEntry.trim();
        if (!trimmed || !path.isAbsolute(trimmed)) continue;
        const resolved = path.resolve(trimmed);
        if (!isStrictlyInsideHome(resolved) || isSensitive(resolved)) continue;
        const matchedMise = miseRoots.find((root) => isWithinDirectory(path, resolved, root));
        if (matchedMise !== undefined) {
          yield* addMiseRoot(matchedMise);
          continue;
        }
        const matchedKnown = knownRoots.find((root) => isWithinDirectory(path, resolved, root));
        if (matchedKnown !== undefined) {
          yield* addIfExistingDir(matchedKnown);
          continue;
        }
        yield* addIfExistingDir(resolved);
      }
    }

    const miseDataDir = input.env.MISE_DATA_DIR?.trim();
    if (miseDataDir && path.isAbsolute(miseDataDir)) {
      yield* addMiseRoot(miseDataDir);
    }
    for (const key of TOOLCHAIN_DIR_ENV_KEYS) {
      const value = input.env[key]?.trim();
      if (value && path.isAbsolute(value)) {
        yield* addIfExistingDir(value);
      }
    }

    return [...results];
  },
);

export function resolveDarwinUserCacheDirFromEnv(
  env: NodeJS.ProcessEnv | undefined,
): string | undefined {
  const explicit = env?.DARWIN_USER_CACHE_DIR?.trim();
  if (explicit && explicit.startsWith("/")) return explicit;
  const tmpDir = env?.TMPDIR?.trim();
  if (!tmpDir) return undefined;
  const match = DARWIN_USER_TEMP_DIR_PATTERN.exec(tmpDir);
  return match?.[1] ? `${match[1]}/C` : undefined;
}

export const resolveDarwinUserCacheDir = Effect.fn("antigravitySandbox.resolveDarwinUserCacheDir")(
  function* (input: {
    readonly platform: NodeJS.Platform;
    readonly darwinUserCacheDir?: string | undefined;
    readonly env?: NodeJS.ProcessEnv | undefined;
    readonly fallbackEnv?: NodeJS.ProcessEnv | undefined;
  }): Effect.fn.Return<string | undefined> {
    if (input.platform !== "darwin") return undefined;
    const explicit = input.darwinUserCacheDir?.trim();
    if (explicit && explicit.startsWith("/")) return explicit;
    const fromEnv =
      resolveDarwinUserCacheDirFromEnv(input.env) ??
      resolveDarwinUserCacheDirFromEnv(input.fallbackEnv);
    if (fromEnv !== undefined) return fromEnv;
    const spawnerOption = yield* Effect.serviceOption(ChildProcessSpawner.ChildProcessSpawner);
    if (Option.isNone(spawnerOption)) return undefined;
    return yield* spawnerOption.value
      .string(
        ChildProcess.make("/usr/bin/getconf", ["DARWIN_USER_CACHE_DIR"], {
          env: {},
          extendEnv: false,
        }),
      )
      .pipe(
        Effect.map((output) => {
          const trimmed = output.trim();
          return trimmed.startsWith("/") ? trimmed : undefined;
        }),
        Effect.orElseSucceed(() => undefined),
      );
  },
);

const resolveDarwinClangCacheWritePaths = Effect.fn(
  "antigravitySandbox.resolveDarwinClangCacheWritePaths",
)(function* (input: {
  readonly platform?: NodeJS.Platform | undefined;
  readonly darwinUserCacheDir?: string | undefined;
  readonly userHome?: string | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
}): Effect.fn.Return<ReadonlyArray<string>, never, FileSystem.FileSystem | Path.Path> {
  if (input.platform !== undefined && input.platform !== "darwin") return [];
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const rawCacheDir =
    input.darwinUserCacheDir?.trim() || resolveDarwinUserCacheDirFromEnv(input.env);
  if (!rawCacheDir || !isSafePermissionPath(rawCacheDir, path)) return [];

  const resolvedCacheDir = path.resolve(rawCacheDir);
  if (!(yield* isExistingDirectory(fs, resolvedCacheDir))) return [];
  const realCacheDir = yield* realPathOrResolved(fs, path, resolvedCacheDir);

  let sensitiveRoots: ReadonlyArray<string> = [];
  if (input.userHome !== undefined) {
    const resolvedHome = path.resolve(input.userHome);
    const realHome = yield* realPathOrResolved(fs, path, resolvedHome);
    const homeVariants = resolvedHome === realHome ? [realHome] : [realHome, resolvedHome];
    sensitiveRoots = homeVariants.flatMap((home) =>
      SENSITIVE_HOME_SEGMENTS.map((segments) => path.join(home, ...segments)),
    );
  }
  const isSensitive = (candidate: string) =>
    sensitiveRoots.some((blocked) => isWithinDirectory(path, candidate, blocked));
  if (isSensitive(resolvedCacheDir) || isSensitive(realCacheDir)) return [];

  const results = new Set<string>();
  const cacheVariants =
    resolvedCacheDir === realCacheDir ? [realCacheDir] : [realCacheDir, resolvedCacheDir];
  for (const cacheRoot of cacheVariants) {
    // Clang/Swift write module caches under `$DARWIN_USER_CACHE_DIR/clang` and may create it on first build.
    const clangDir = path.join(cacheRoot, "clang");
    const realClangDir = yield* realPathOrResolved(fs, path, clangDir);
    if (isSensitive(clangDir) || isSensitive(realClangDir)) continue;
    if (isSafePermissionPath(realClangDir, path)) results.add(realClangDir);
    if (clangDir !== realClangDir && isSafePermissionPath(clangDir, path)) {
      results.add(clangDir);
    }
  }
  return [...results];
});

/**
 * Computes `permissions.allow` rules so `agy` in `auto` mode (Seatbelt / OS terminal sandbox)
 * can run git commands in worktrees, read the repository's main checkout and sibling worktrees,
 * execute user-local toolchains (such as mise-managed Node and pnpm) on `PATH`, and write
 * macOS Clang/Swift module caches under `$DARWIN_USER_CACHE_DIR/clang`.
 */
export const resolveAntigravitySandboxAllowRules = Effect.fn(
  "antigravitySandbox.resolveAllowRules",
)(function* (input: {
  readonly cwd: string;
  readonly extraRoots?: ReadonlyArray<string>;
  readonly worktreesDirectories?: ReadonlyArray<string>;
  readonly userHome?: string | undefined;
  readonly env?: NodeJS.ProcessEnv | undefined;
  readonly platform?: NodeJS.Platform | undefined;
  readonly darwinUserCacheDir?: string | undefined;
}): Effect.fn.Return<ReadonlyArray<string>, never, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const realCwd = yield* realPathOrResolved(fs, path, input.cwd);
  const extraRealRoots = yield* Effect.forEach(input.extraRoots ?? [], (root) =>
    realPathOrResolved(fs, path, root),
  );
  const workspaceRealRoots = [realCwd, ...extraRealRoots];
  const isCoveredByWorkspace = (realTarget: string) =>
    workspaceRealRoots.some((root) => isWithinDirectory(path, realTarget, root));

  const writePaths = new Set<string>();
  const readPaths = new Set<string>();

  const addPathVariants = Effect.fnUntraced(function* (set: Set<string>, target: string) {
    const resolved = path.resolve(target);
    const real = yield* realPathOrResolved(fs, path, resolved);
    if (isSafePermissionPath(real, path)) set.add(real);
    if (resolved !== real && isSafePermissionPath(resolved, path)) set.add(resolved);
  });

  const rootsToInspect = [input.cwd, ...(input.extraRoots ?? [])];
  const seenCommonDirs = new Set<string>();

  for (const root of rootsToInspect) {
    const topology = yield* resolveGitTopology(root);
    if (topology === undefined) continue;

    const realCommonGitDir = yield* realPathOrResolved(fs, path, topology.commonGitDir);
    const realGitDir = yield* realPathOrResolved(fs, path, topology.gitDir);

    // Seatbelt blocks writes inside `.git` even in the main checkout unless allowed explicitly.
    yield* addPathVariants(writePaths, topology.commonGitDir);
    if (
      !isWithinDirectory(path, realGitDir, realCommonGitDir) &&
      !isCoveredByWorkspace(realGitDir)
    ) {
      yield* addPathVariants(writePaths, topology.gitDir);
    }

    // Submodules and worktrees missing their back-pointer have no main checkout or sibling entry.
    if (!isCoveredByWorkspace(topology.repoRoot)) {
      yield* addPathVariants(readPaths, topology.repoRoot);
    }

    if (seenCommonDirs.has(realCommonGitDir)) continue;
    seenCommonDirs.add(realCommonGitDir);

    if (topology.mainCheckout !== undefined) {
      const realMain = yield* realPathOrResolved(fs, path, topology.mainCheckout);
      if (!isCoveredByWorkspace(realMain)) {
        yield* addPathVariants(readPaths, topology.mainCheckout);
      }
    }

    const siblings = yield* listSiblingWorktrees(realCommonGitDir);
    for (const sibling of siblings) {
      const realSibling = yield* realPathOrResolved(fs, path, sibling);
      if (!isCoveredByWorkspace(realSibling)) {
        yield* addPathVariants(readPaths, sibling);
      }
    }

    const repoName = path.basename(topology.mainCheckout ?? topology.repoRoot);
    if (repoName.length > 0 && repoName !== "." && repoName !== "..") {
      for (const worktreesRoot of input.worktreesDirectories ?? []) {
        const rootExists = yield* fs.stat(worktreesRoot).pipe(
          Effect.map((info) => info.type === "Directory"),
          Effect.orElseSucceed(() => false),
        );
        if (!rootExists) continue;
        const resolvedRoot = path.resolve(worktreesRoot);
        const realRoot = yield* realPathOrResolved(fs, path, resolvedRoot);
        const projectWorktrees = path.join(realRoot, repoName);
        if (
          isSafePermissionPath(projectWorktrees, path) &&
          !isCoveredByWorkspace(projectWorktrees)
        ) {
          readPaths.add(projectWorktrees);
        }
        if (resolvedRoot !== realRoot) {
          const unresolvedProjectWorktrees = path.join(resolvedRoot, repoName);
          if (
            isSafePermissionPath(unresolvedProjectWorktrees, path) &&
            !isCoveredByWorkspace(unresolvedProjectWorktrees)
          ) {
            readPaths.add(unresolvedProjectWorktrees);
          }
        }
      }
    }
  }

  const toolchainReadPaths = yield* resolveToolchainReadPaths({
    userHome: input.userHome,
    env: input.env,
  });
  for (const target of toolchainReadPaths) {
    if (!isCoveredByWorkspace(target)) {
      readPaths.add(target);
    }
  }

  const darwinClangCacheWritePaths = yield* resolveDarwinClangCacheWritePaths({
    platform: input.platform,
    darwinUserCacheDir: input.darwinUserCacheDir,
    userHome: input.userHome,
    env: input.env,
  });
  for (const target of darwinClangCacheWritePaths) {
    const realTarget = yield* realPathOrResolved(fs, path, target);
    if (!isCoveredByWorkspace(realTarget)) {
      writePaths.add(target);
    }
  }

  const rules: Array<string> = [];
  for (const target of [...writePaths].toSorted()) {
    rules.push(`write_file(${target})`);
  }
  for (const target of [...readPaths].toSorted()) {
    if (!writePaths.has(target)) {
      rules.push(`read_file(${target})`);
    }
  }
  return rules;
});

/**
 * Creates a scoped per-process `--cli_dir_name` under `<acpDirectory>/tmp/` holding a merged
 * `settings.json` combining shared `~/.gemini/antigravity-cli/settings.json` settings,
 * profile-local settings, instance auth/gcp, and this session's sandbox `permissions.allow` rules
 * so every Antigravity instance stays in sync without clobbering or leaking repository permissions.
 */
export const prepareAntigravitySessionCliDir = Effect.fn("antigravitySandbox.prepareSessionCliDir")(
  function* (input: {
    readonly acpDirectory: string;
    readonly platform: NodeJS.Platform;
    readonly auth: AntigravityAuthConfig;
    readonly cwd: string;
    readonly extraRoots?: ReadonlyArray<string>;
    readonly worktreesDirectories?: ReadonlyArray<string>;
    readonly userHome?: string | undefined;
    readonly env?: NodeJS.ProcessEnv | undefined;
    readonly fallbackEnv?: NodeJS.ProcessEnv | undefined;
    readonly darwinUserCacheDir?: string | undefined;
  }): Effect.fn.Return<
    string | undefined,
    never,
    FileSystem.FileSystem | Path.Path | SecureRandom.SecureRandom | Scope.Scope
  > {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const random = yield* SecureRandom.SecureRandom;
    const darwinUserCacheDir = yield* resolveDarwinUserCacheDir({
      platform: input.platform,
      ...(input.darwinUserCacheDir === undefined
        ? {}
        : { darwinUserCacheDir: input.darwinUserCacheDir }),
      ...(input.env === undefined ? {} : { env: input.env }),
      ...(input.fallbackEnv === undefined ? {} : { fallbackEnv: input.fallbackEnv }),
    });
    const allowRules = yield* resolveAntigravitySandboxAllowRules({
      cwd: input.cwd,
      platform: input.platform,
      ...(darwinUserCacheDir === undefined ? {} : { darwinUserCacheDir }),
      ...(input.extraRoots === undefined ? {} : { extraRoots: input.extraRoots }),
      ...(input.worktreesDirectories === undefined
        ? {}
        : { worktreesDirectories: input.worktreesDirectories }),
      ...(input.userHome === undefined ? {} : { userHome: input.userHome }),
      ...(input.env === undefined ? {} : { env: input.env }),
    });
    const userCliSettingsPath =
      input.userHome === undefined
        ? undefined
        : path.join(input.userHome, ".gemini", "antigravity-cli", "settings.json");
    const userCliText =
      userCliSettingsPath === undefined
        ? undefined
        : yield* fs.readFileString(userCliSettingsPath).pipe(
            Effect.catchReason("PlatformError", "NotFound", () => Effect.undefined),
            Effect.catch((error) =>
              Effect.logWarning("Could not read Antigravity user CLI settings.", {
                userCliSettingsPath,
                error,
              }).pipe(Effect.as(undefined)),
            ),
          );
    if (
      userCliText !== undefined &&
      userCliText.trim() !== "" &&
      parseJsonRecordOrUndefined(userCliText) === undefined
    ) {
      yield* Effect.logWarning("Could not parse Antigravity user CLI settings.", {
        userCliSettingsPath,
      });
    }
    const sharedUserSettings = extractSharedAntigravityUserSettings(userCliText);
    if (allowRules.length === 0 && Object.keys(sharedUserSettings).length === 0) return undefined;

    const baseSettings = yield* fs
      .readFileString(path.join(input.acpDirectory, "settings.json"))
      .pipe(Effect.orElseSucceed(() => undefined));
    const mergedSettings = mergeAntigravitySessionSettings({
      userCliText,
      profileText: baseSettings,
      auth: input.auth,
      extraAllowRules: allowRules,
    });

    const cliDirName = path.join("tmp", `cli-${yield* random.uuidV4()}`);
    const cliDirectory = path.join(input.acpDirectory, cliDirName);
    const created = yield* Effect.gen(function* () {
      yield* fs.makeDirectory(cliDirectory, { recursive: true, mode: 0o700 });
      if (input.platform !== "win32") {
        yield* fs.chmod(cliDirectory, 0o700);
      }
      yield* fs.writeFileString(path.join(cliDirectory, "settings.json"), mergedSettings);
      return true;
    }).pipe(
      Effect.catch((error) =>
        Effect.logWarning("Could not write Antigravity session sandbox settings.", {
          cliDirectory,
          error,
        }).pipe(Effect.as(false)),
      ),
    );
    if (!created) return undefined;

    yield* Effect.addFinalizer(() =>
      fs.remove(cliDirectory, { recursive: true, force: true }).pipe(Effect.ignore),
    );
    return cliDirName;
  },
);
