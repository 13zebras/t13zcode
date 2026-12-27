import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { symlinksSupported } from "@t3tools/shared/testing/symlinks";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Scope from "effect/Scope";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";

import {
  type AntigravityAuthConfig,
  buildAntigravityAcpSpawnInput,
  prepareAntigravityProfile,
} from "../provider/antigravityAuthSupport.ts";
import {
  extractSharedAntigravityUserSettings,
  mergeAntigravityProfileSettings,
  mergeAntigravitySessionSettings,
  prepareAntigravitySessionCliDir,
  resolveAntigravitySandboxAllowRules,
  resolveDarwinUserCacheDir,
  resolveDarwinUserCacheDirFromEnv,
} from "./antigravitySandbox.ts";

const testLayer = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);

const personalAuth: AntigravityAuthConfig = {
  authMethod: "oauth-personal",
  apiKey: "",
  gcpProject: "",
  gcpLocation: "",
};

const enterpriseAuth: AntigravityAuthConfig = {
  authMethod: "oauth-business",
  apiKey: "",
  gcpProject: "my-gcp-project",
  gcpLocation: "us-central1",
};

describe("mergeAntigravityProfileSettings", () => {
  it("preserves existing permissions and other keys while updating auth and gcp", () => {
    const existing = JSON.stringify({
      auth: { type: "gemini-api-key" },
      agentMode: "auto",
      permissions: {
        allow: ["read_file(/custom/path)"],
        deny: ["command(rm -rf)"],
      },
    });
    const merged = JSON.parse(
      mergeAntigravityProfileSettings(existing, enterpriseAuth, [
        "write_file(/repo/.git)",
        "read_file(/custom/path)",
        "read_file(/repo/wt)",
      ]),
    ) as Record<string, unknown>;

    expect(merged).toEqual({
      auth: { type: "oauth-business" },
      gcp: { project: "my-gcp-project", location: "us-central1" },
      agentMode: "auto",
      permissions: {
        allow: ["read_file(/custom/path)", "write_file(/repo/.git)", "read_file(/repo/wt)"],
        deny: ["command(rm -rf)"],
      },
    });
  });

  it("removes stale gcp config and falls back cleanly on missing or malformed JSON", () => {
    const cleared = JSON.parse(
      mergeAntigravityProfileSettings(
        JSON.stringify({ auth: { type: "oauth-business" }, gcp: { project: "old" } }),
        personalAuth,
      ),
    ) as Record<string, unknown>;
    expect(cleared).toEqual({ auth: { type: "oauth-personal" } });

    const fromBroken = JSON.parse(
      mergeAntigravityProfileSettings("{not-json", personalAuth, ["write_file(/a/.git)"]),
    ) as Record<string, unknown>;
    expect(fromBroken).toEqual({
      auth: { type: "oauth-personal" },
      permissions: { allow: ["write_file(/a/.git)"] },
    });
  });
});

describe("mergeAntigravitySessionSettings", () => {
  it("layers shared CLI settings, profile settings, auth/gcp, and sandbox rules while stripping instance/ACP keys", () => {
    const userCliText = JSON.stringify({
      allowNonWorkspaceAccess: true,
      model: "Gemini 4 Neon (Medium)",
      toolPermission: "proceed-in-sandbox",
      auth: { type: "gemini-api-key" },
      gcp: { project: "cli-project", location: "us-west1" },
      trustedWorkspaces: ["/Users/tom/coding/t13zcode"],
      verbosity: "high",
      permissions: {
        allow: ["command(git)", "command(gh)", "mcp(linear/*)"],
        deny: ["command(rm -rf)"],
        ask: ["command(curl)"],
      },
    });
    const profileText = JSON.stringify({
      auth: { type: "oauth-personal" },
      permissions: {
        allow: ["command(gh)", "read_file(/saved/in/profile)"],
        deny: ["command(rm -rf)", "command(dd)"],
      },
    });

    expect(extractSharedAntigravityUserSettings(userCliText)).toEqual({
      allowNonWorkspaceAccess: true,
      trustedWorkspaces: ["/Users/tom/coding/t13zcode"],
      verbosity: "high",
      permissions: {
        allow: ["command(git)", "command(gh)", "mcp(linear/*)"],
        deny: ["command(rm -rf)"],
        ask: ["command(curl)"],
      },
    });

    const merged = JSON.parse(
      mergeAntigravitySessionSettings({
        userCliText,
        profileText,
        auth: enterpriseAuth,
        extraAllowRules: ["write_file(/repo/.git)", "command(git)"],
      }),
    ) as Record<string, unknown>;

    expect(merged).toEqual({
      allowNonWorkspaceAccess: true,
      trustedWorkspaces: ["/Users/tom/coding/t13zcode"],
      verbosity: "high",
      auth: { type: "oauth-business" },
      gcp: { project: "my-gcp-project", location: "us-central1" },
      permissions: {
        allow: [
          "command(git)",
          "command(gh)",
          "mcp(linear/*)",
          "read_file(/saved/in/profile)",
          "write_file(/repo/.git)",
        ],
        deny: ["command(rm -rf)", "command(dd)"],
        ask: ["command(curl)"],
      },
    });
  });

  it("omits gcp when the instance uses personal auth even if the CLI file had gcp", () => {
    const merged = JSON.parse(
      mergeAntigravitySessionSettings({
        userCliText: JSON.stringify({
          gcp: { project: "cli-project" },
          verbosity: "high",
        }),
        auth: personalAuth,
      }),
    ) as Record<string, unknown>;

    expect(merged).toEqual({
      verbosity: "high",
      auth: { type: "oauth-personal" },
    });
  });
});

describe("resolveAntigravitySandboxAllowRules", () => {
  it.effect(
    "allows common .git (rw) and main checkout + sibling worktrees (ro) for a git worktree",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-sandbox-wt-" }),
        );
        const mainRepo = path.join(root, "course-platform");
        const commonGit = path.join(mainRepo, ".git");
        const wt1Meta = path.join(commonGit, "worktrees", "wt1");
        const wt2Meta = path.join(commonGit, "worktrees", "wt2");
        const worktreesBase = path.join(root, "worktrees");
        const projectWorktrees = path.join(worktreesBase, "course-platform");
        const wt1 = path.join(projectWorktrees, "1");
        const wt2 = path.join(projectWorktrees, "2");
        const wt1Nested = path.join(wt1, "packages", "web");

        for (const dir of [wt1Meta, wt2Meta, wt1Nested, wt2]) {
          yield* fs.makeDirectory(dir, { recursive: true });
        }
        // Relative gitdir + commondir in wt1; absolute in wt2 metadata.
        yield* fs.writeFileString(
          path.join(wt1, ".git"),
          `gitdir: ${path.relative(wt1, wt1Meta)}\n`,
        );
        yield* fs.writeFileString(path.join(wt1Meta, "commondir"), "../..\n");
        yield* fs.writeFileString(path.join(wt1Meta, "gitdir"), `${path.join(wt1, ".git")}\n`);
        yield* fs.writeFileString(path.join(wt2, ".git"), `gitdir: ${wt2Meta}\n`);
        yield* fs.writeFileString(path.join(wt2Meta, "commondir"), "../..\n");
        yield* fs.writeFileString(path.join(wt2Meta, "gitdir"), `${path.join(wt2, ".git")}\n`);

        const rulesAtRoot = yield* resolveAntigravitySandboxAllowRules({
          cwd: wt1,
          worktreesDirectories: [worktreesBase],
        });

        expect(rulesAtRoot).toContain(`write_file(${commonGit})`);
        expect(rulesAtRoot).toContain(`read_file(${mainRepo})`);
        expect(rulesAtRoot).toContain(`read_file(${wt2})`);
        expect(rulesAtRoot).toContain(`read_file(${projectWorktrees})`);
        expect(rulesAtRoot).not.toContain(`read_file(${wt1})`);

        // A nested subdirectory cwd still needs its worktree root readable so git finds `.git`.
        const rulesNested = yield* resolveAntigravitySandboxAllowRules({
          cwd: wt1Nested,
          worktreesDirectories: [worktreesBase],
        });
        expect(rulesNested).toContain(`write_file(${commonGit})`);
        expect(rulesNested).toContain(`read_file(${wt1})`);
      }).pipe(Effect.provide(testLayer)),
  );

  it.effect(
    "allows .git writes and reading sibling worktrees and project worktrees folder from a main checkout",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-sandbox-main-" }),
        );
        const mainRepo = path.join(root, "my-app");
        const commonGit = path.join(mainRepo, ".git");
        const wtMeta = path.join(commonGit, "worktrees", "slot-1");
        const worktreesBase = path.join(root, "worktrees");
        const wt1 = path.join(worktreesBase, "my-app", "1");

        for (const dir of [wtMeta, wt1]) {
          yield* fs.makeDirectory(dir, { recursive: true });
        }
        yield* fs.writeFileString(path.join(wtMeta, "gitdir"), `${path.join(wt1, ".git")}\n`);

        const rules = yield* resolveAntigravitySandboxAllowRules({
          cwd: mainRepo,
          worktreesDirectories: [worktreesBase],
        });

        expect(rules).toContain(`write_file(${commonGit})`);
        expect(rules).toContain(`read_file(${wt1})`);
        expect(rules).toContain(`read_file(${path.join(worktreesBase, "my-app")})`);
      }).pipe(Effect.provide(testLayer)),
  );

  it.effect.skipIf(!symlinksSupported)(
    "resolves relative gitdir paths from a symlinked cwd and a symlinked common dir",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-sandbox-symlink-" }),
        );
        const mainRepo = path.join(root, "deep", "repo");
        const commonGit = path.join(mainRepo, ".git");
        const repoLink = path.join(root, "repolink");
        const wt1 = path.join(root, "a", "b", "wt1");
        const wt1Link = path.join(root, "wt1link");
        const wt1Meta = path.join(commonGit, "worktrees", "wt1");
        const wt2 = path.join(root, "wt2");
        const wt2Meta = path.join(commonGit, "worktrees", "wt2");
        for (const dir of [wt1, wt1Meta, wt2, wt2Meta]) {
          yield* fs.makeDirectory(dir, { recursive: true });
        }
        yield* fs.symlink(mainRepo, repoLink);
        yield* fs.symlink(wt1, wt1Link);
        // Both relative paths resolve correctly only against the real (unsymlinked) directories.
        yield* fs.writeFileString(
          path.join(wt1, ".git"),
          `gitdir: ${path.relative(wt1, path.join(repoLink, ".git", "worktrees", "wt1"))}\n`,
        );
        yield* fs.writeFileString(path.join(wt1Meta, "commondir"), "../..\n");
        yield* fs.writeFileString(
          path.join(wt2Meta, "gitdir"),
          `${path.relative(wt2Meta, path.join(wt2, ".git"))}\n`,
        );

        const rules = yield* resolveAntigravitySandboxAllowRules({ cwd: wt1Link });

        expect(rules).toContain(`write_file(${commonGit})`);
        expect(rules).toContain(`read_file(${mainRepo})`);
        expect(rules).toContain(`read_file(${wt2})`);
      }).pipe(Effect.provide(testLayer)),
  );

  it.effect("allows reading a submodule root from a nested subfolder", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.realPath(
        yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-sandbox-submodule-" }),
      );
      const superproject = path.join(root, "super");
      const moduleGit = path.join(superproject, ".git", "modules", "sub");
      const submodule = path.join(superproject, "sub");
      const nested = path.join(submodule, "packages", "web");
      for (const dir of [moduleGit, nested]) {
        yield* fs.makeDirectory(dir, { recursive: true });
      }
      yield* fs.writeFileString(path.join(submodule, ".git"), "gitdir: ../.git/modules/sub\n");

      const rules = yield* resolveAntigravitySandboxAllowRules({ cwd: nested });

      expect(rules).toContain(`write_file(${moduleGit})`);
      expect(rules).toContain(`read_file(${submodule})`);
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("returns no rules for a plain non-git folder", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fs.realPath(
        yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-sandbox-plain-" }),
      );
      const rules = yield* resolveAntigravitySandboxAllowRules({ cwd: root });
      expect(rules).toEqual([]);
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect(
    "allows user-local toolchain roots on PATH and env vars while skipping sensitive dirs",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-sandbox-tools-" }),
        );
        const home = path.join(root, "home");
        const workspace = path.join(root, "workspace");
        const miseInstalls = path.join(home, ".local", "share", "mise", "installs");
        const miseNodeBin = path.join(miseInstalls, "node", "26.14.0", "bin");
        const miseShims = path.join(home, ".local", "share", "mise", "shims");
        const pnpmRoot = path.join(home, ".local", "share", "pnpm");
        const pnpmBin = path.join(pnpmRoot, "bin");
        const vitePlusRoot = path.join(home, ".local", "share", "vite-plus");
        const vitePlusBin = path.join(vitePlusRoot, "bin");
        const localBin = path.join(home, ".local", "bin");
        const sshDir = path.join(home, ".ssh");
        const profileBin = path.join(home, ".t13z", "userdata", "providers", "antigravity", "bin");
        const voltaHome = path.join(root, "custom-volta");

        for (const dir of [
          workspace,
          miseNodeBin,
          miseShims,
          pnpmBin,
          vitePlusBin,
          localBin,
          sshDir,
          profileBin,
          voltaHome,
        ]) {
          yield* fs.makeDirectory(dir, { recursive: true });
        }

        const rules = yield* resolveAntigravitySandboxAllowRules({
          cwd: workspace,
          userHome: home,
          env: {
            PATH: [
              profileBin,
              miseNodeBin,
              pnpmBin,
              vitePlusBin,
              localBin,
              sshDir,
              home,
              "/opt/homebrew/bin",
              "/usr/bin",
            ].join(path.sep === "\\" ? ";" : ":"),
            VOLTA_HOME: voltaHome,
          },
        });

        expect(rules).toContain(`read_file(${miseInstalls})`);
        expect(rules).toContain(`read_file(${miseShims})`);
        expect(rules).toContain(`read_file(${pnpmRoot})`);
        expect(rules).toContain(`read_file(${vitePlusRoot})`);
        expect(rules).toContain(`read_file(${localBin})`);
        expect(rules).toContain(`read_file(${voltaHome})`);
        expect(rules).not.toContain(`read_file(${sshDir})`);
        expect(rules).not.toContain(`read_file(${profileBin})`);
        expect(rules).not.toContain(`read_file(${home})`);
        expect(rules).not.toContain("read_file(/opt/homebrew/bin)");
      }).pipe(Effect.provide(testLayer)),
  );

  it("derives DARWIN_USER_CACHE_DIR from explicit env or macOS TMPDIR", () => {
    expect(
      resolveDarwinUserCacheDirFromEnv({
        DARWIN_USER_CACHE_DIR: "/var/folders/qq/hash123/C/",
        TMPDIR: "/tmp",
      }),
    ).toBe("/var/folders/qq/hash123/C/");
    expect(
      resolveDarwinUserCacheDirFromEnv({
        TMPDIR: "/var/folders/qq/hash123/T/",
      }),
    ).toBe("/var/folders/qq/hash123/C");
    expect(
      resolveDarwinUserCacheDirFromEnv({
        TMPDIR: "/private/var/folders/qq/hash123/T",
      }),
    ).toBe("/private/var/folders/qq/hash123/C");
    expect(resolveDarwinUserCacheDirFromEnv({ TMPDIR: "/tmp" })).toBeUndefined();
  });

  it.effect("falls back to getconf DARWIN_USER_CACHE_DIR only on darwin when env lacks it", () =>
    Effect.gen(function* () {
      const commands: Array<ReadonlyArray<string>> = [];
      const stdoutBytes = new TextEncoder().encode("/var/folders/qq/from-getconf/C/\n");
      const mockSpawner = ChildProcessSpawner.make((command) => {
        if (ChildProcess.isStandardCommand(command)) {
          commands.push([command.command, ...command.args.map(String)]);
        }
        return Effect.succeed(
          ChildProcessSpawner.makeHandle({
            pid: ChildProcessSpawner.ProcessId(1),
            exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(0)),
            exitStatus: Effect.succeed({
              _tag: "Exited",
              code: ChildProcessSpawner.ExitCode(0),
            }),
            isRunning: Effect.succeed(false),
            kill: () => Effect.void,
            unref: Effect.succeed(Effect.void),
            stdin: Sink.drain,
            stdout: Stream.make(stdoutBytes),
            stderr: Stream.empty,
            all: Stream.make(stdoutBytes),
            getInputFd: () => Sink.drain,
            getOutputFd: () => Stream.empty,
          }),
        );
      });

      const linuxResult = yield* resolveDarwinUserCacheDir({
        platform: "linux",
        env: { TMPDIR: "/tmp" },
      }).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, mockSpawner));
      expect(linuxResult).toBeUndefined();
      expect(commands).toEqual([]);

      const fromTmpDir = yield* resolveDarwinUserCacheDir({
        platform: "darwin",
        env: { TMPDIR: "/var/folders/qq/from-tmpdir/T/" },
      }).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, mockSpawner));
      expect(fromTmpDir).toBe("/var/folders/qq/from-tmpdir/C");
      expect(commands).toEqual([]);

      const fromGetconf = yield* resolveDarwinUserCacheDir({
        platform: "darwin",
        env: { TMPDIR: "/tmp" },
      }).pipe(Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, mockSpawner));
      expect(fromGetconf).toBe("/var/folders/qq/from-getconf/C/");
      expect(commands).toEqual([["/usr/bin/getconf", "DARWIN_USER_CACHE_DIR"]]);
    }),
  );

  it.effect("allows writing macOS Clang/Swift module cache under DARWIN_USER_CACHE_DIR/clang", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.realPath(
        yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-sandbox-clang-" }),
      );
      const workspace = path.join(root, "swift-app");
      const home = path.join(root, "home");
      const sshDir = path.join(home, ".ssh");
      const realCacheDir = path.join(root, "private-var", "C");
      const symlinkCacheDir = path.join(root, "var-link-C");
      for (const dir of [workspace, sshDir, realCacheDir]) {
        yield* fs.makeDirectory(dir, { recursive: true });
      }
      if (symlinksSupported) {
        yield* fs.symlink(realCacheDir, symlinkCacheDir);
      }

      // `clang/` does not exist yet: both real and symlinked variants are still allowed.
      const darwinRules = yield* resolveAntigravitySandboxAllowRules({
        cwd: workspace,
        platform: "darwin",
        userHome: home,
        env: {
          DARWIN_USER_CACHE_DIR: symlinksSupported ? symlinkCacheDir : realCacheDir,
        },
      });
      expect(darwinRules).toContain(`write_file(${path.join(realCacheDir, "clang")})`);
      if (symlinksSupported) {
        expect(darwinRules).toContain(`write_file(${path.join(symlinkCacheDir, "clang")})`);
      }

      // Non-darwin platforms never emit Darwin clang cache rules.
      const linuxRules = yield* resolveAntigravitySandboxAllowRules({
        cwd: workspace,
        platform: "linux",
        userHome: home,
        env: { DARWIN_USER_CACHE_DIR: realCacheDir },
      });
      expect(linuxRules).toEqual([]);

      // Sensitive home directories are rejected even if set as DARWIN_USER_CACHE_DIR.
      const sensitiveRules = yield* resolveAntigravitySandboxAllowRules({
        cwd: workspace,
        platform: "darwin",
        userHome: home,
        env: { DARWIN_USER_CACHE_DIR: sshDir },
      });
      expect(sensitiveRules).toEqual([]);
    }).pipe(Effect.provide(testLayer)),
  );
});

describe("prepareAntigravityProfile and per-session CLI dir", () => {
  it.effect("preserves existing permissions in profile settings.json on prepare", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-profile-merge-" });
      const profileDirectory = path.join(root, "profile");
      const acpDirectory = path.join(profileDirectory, "antigravity-acp");
      yield* fs.makeDirectory(acpDirectory, { recursive: true });
      yield* fs.writeFileString(
        path.join(acpDirectory, "settings.json"),
        JSON.stringify({
          auth: { type: "gemini-api-key" },
          permissions: { allow: ["read_file(/saved/by/user)"] },
        }),
      );

      const prepare = prepareAntigravityProfile({
        profileDirectory,
        userHome: path.join(root, "home"),
        auth: personalAuth,
      });
      const settingsPath = path.join(acpDirectory, "settings.json");
      yield* prepare;
      const pastSeconds = 1_577_836_800;
      yield* fs.utimes(settingsPath, pastSeconds, pastSeconds);

      // Concurrent launches leave already-merged settings untouched.
      yield* Effect.all([prepare, prepare], { concurrency: "unbounded" });

      const saved = JSON.parse(yield* fs.readFileString(settingsPath)) as Record<string, unknown>;
      expect(saved).toEqual({
        auth: { type: "oauth-personal" },
        permissions: { allow: ["read_file(/saved/by/user)"] },
      });
      expect(Option.getOrUndefined((yield* fs.stat(settingsPath)).mtime)?.getTime()).toBe(
        pastSeconds * 1000,
      );
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect(
    "creates and cleans up a scoped per-session cli_dir_name with merged sandbox rules",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-clidir-" }),
        );
        const acpDirectory = path.join(root, "profile", "antigravity-acp");
        const mainRepo = path.join(root, "repo");
        const commonGit = path.join(mainRepo, ".git");
        const wtMeta = path.join(commonGit, "worktrees", "wt1");
        const wt1 = path.join(root, "wt1");
        for (const dir of [acpDirectory, wtMeta, wt1]) {
          yield* fs.makeDirectory(dir, { recursive: true });
        }
        yield* fs.writeFileString(
          path.join(acpDirectory, "settings.json"),
          JSON.stringify({
            auth: { type: "oauth-personal" },
            permissions: { allow: ["read_file(/existing/rule)"] },
          }),
        );
        yield* fs.writeFileString(path.join(wt1, ".git"), `gitdir: ${wtMeta}\n`);
        yield* fs.writeFileString(path.join(wtMeta, "commondir"), "../..\n");

        const darwinCacheDir = path.join(root, "darwin-cache");
        yield* fs.makeDirectory(darwinCacheDir, { recursive: true });
        const sessionScope = yield* Scope.make();
        const cliDirName = yield* prepareAntigravitySessionCliDir({
          acpDirectory,
          platform: "darwin",
          auth: personalAuth,
          cwd: wt1,
          darwinUserCacheDir: darwinCacheDir,
        }).pipe(Effect.provideService(Scope.Scope, sessionScope));

        expect(cliDirName).toBeDefined();
        const cliDirectory = path.join(acpDirectory, cliDirName!);
        const sessionSettings = JSON.parse(
          yield* fs.readFileString(path.join(cliDirectory, "settings.json")),
        ) as { permissions?: { allow?: Array<string> } };
        expect(sessionSettings.permissions?.allow).toContain("read_file(/existing/rule)");
        expect(sessionSettings.permissions?.allow).toContain(`write_file(${commonGit})`);
        expect(sessionSettings.permissions?.allow).toContain(`read_file(${mainRepo})`);
        expect(sessionSettings.permissions?.allow).toContain(
          `write_file(${path.join(darwinCacheDir, "clang")})`,
        );

        const spawn = buildAntigravityAcpSpawnInput({
          installation: { executablePath: "/usr/bin/agy" },
          profile: {
            platform: "darwin",
            geminiHome: path.dirname(acpDirectory),
            acpDirectory,
            tokenPath: path.join(acpDirectory, "acp_token.json"),
            browserCommand: "helper",
          },
          cwd: wt1,
          cliDirName,
        });
        expect(spawn.args).toContain("--cli_dir_name");
        expect(spawn.args).toContain(cliDirName);

        yield* Scope.close(sessionScope, { _tag: "Success", value: undefined } as never);
        expect(yield* fs.exists(cliDirectory)).toBe(false);
      }).pipe(Effect.provide(testLayer)),
  );

  it.effect(
    "reads ~/.gemini/antigravity-cli/settings.json fresh per session across profiles and drops removed rules",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const root = yield* fs.realPath(
          yield* fs.makeTempDirectoryScoped({ prefix: "t3-agy-shared-cli-" }),
        );
        const userHome = path.join(root, "home");
        const userCliSettingsPath = path.join(
          userHome,
          ".gemini",
          "antigravity-cli",
          "settings.json",
        );
        const plainWorkspace = path.join(root, "plain-folder");
        const acpDirA = path.join(root, "profile-a", "antigravity-acp");
        const acpDirB = path.join(root, "profile-b", "antigravity-acp");
        for (const dir of [path.dirname(userCliSettingsPath), plainWorkspace, acpDirA, acpDirB]) {
          yield* fs.makeDirectory(dir, { recursive: true });
        }
        yield* fs.writeFileString(
          userCliSettingsPath,
          JSON.stringify({
            allowNonWorkspaceAccess: true,
            model: "Gemini 4 Neon (Medium)",
            toolPermission: "proceed-in-sandbox",
            permissions: { allow: ["command(git)", "command(gh)"] },
            verbosity: "high",
          }),
        );

        const scopeA = yield* Scope.make();
        const cliDirA = yield* prepareAntigravitySessionCliDir({
          acpDirectory: acpDirA,
          platform: "linux",
          auth: personalAuth,
          cwd: plainWorkspace,
          userHome,
        }).pipe(Effect.provideService(Scope.Scope, scopeA));
        expect(cliDirA).toBeDefined();
        const settingsA = JSON.parse(
          yield* fs.readFileString(path.join(acpDirA, cliDirA!, "settings.json")),
        ) as Record<string, unknown>;
        expect(settingsA).toEqual({
          allowNonWorkspaceAccess: true,
          verbosity: "high",
          permissions: { allow: ["command(git)", "command(gh)"] },
          auth: { type: "oauth-personal" },
        });
        yield* Scope.close(scopeA, { _tag: "Success", value: undefined } as never);

        // Removing a rule from ~/.gemini/antigravity-cli/settings.json takes effect on the next launch.
        yield* fs.writeFileString(
          userCliSettingsPath,
          JSON.stringify({
            permissions: { allow: ["command(git)"] },
          }),
        );
        const scopeB = yield* Scope.make();
        const cliDirB = yield* prepareAntigravitySessionCliDir({
          acpDirectory: acpDirB,
          platform: "linux",
          auth: enterpriseAuth,
          cwd: plainWorkspace,
          userHome,
        }).pipe(Effect.provideService(Scope.Scope, scopeB));
        expect(cliDirB).toBeDefined();
        const settingsB = JSON.parse(
          yield* fs.readFileString(path.join(acpDirB, cliDirB!, "settings.json")),
        ) as Record<string, unknown>;
        expect(settingsB).toEqual({
          permissions: { allow: ["command(git)"] },
          auth: { type: "oauth-business" },
          gcp: { project: "my-gcp-project", location: "us-central1" },
        });
        yield* Scope.close(scopeB, { _tag: "Success", value: undefined } as never);

        // If only excluded keys remain and there are no sandbox rules, no temp CLI dir is created.
        yield* fs.writeFileString(
          userCliSettingsPath,
          JSON.stringify({ model: "Gemini 4 Neon", toolPermission: "proceed-in-sandbox" }),
        );
        const scopeC = yield* Scope.make();
        const cliDirC = yield* prepareAntigravitySessionCliDir({
          acpDirectory: acpDirA,
          platform: "linux",
          auth: personalAuth,
          cwd: plainWorkspace,
          userHome,
        }).pipe(Effect.provideService(Scope.Scope, scopeC));
        expect(cliDirC).toBeUndefined();
        yield* Scope.close(scopeC, { _tag: "Success", value: undefined } as never);
      }).pipe(Effect.provide(testLayer)),
  );
});
