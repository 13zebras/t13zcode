// oxlint-disable effecttsgo/node-builtin-import -- Builds fake app folders on disk; plain Node matches the script under test.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import * as NodeURL from "node:url";

import { forkIdentity } from "@t3tools/shared/fork/identity";
import { describe, expect, it, onTestFinished } from "@effect/vitest";

import { type CopyOptions, CopyRefusedError, copyT3Data, defaultCopyPaths } from "./copyT3Data.ts";

const SCRIPT = NodeURL.fileURLToPath(new URL("./copyT3Data.ts", import.meta.url));
const PAIRING_CREDENTIAL = "pairing-credential-never-copied";
const DELETED_CREDENTIAL = "credential-deleted-before-the-copy";
const WEBHOOK_TOKEN = "webhook-token-never-copied";
const HOOK_TOKEN = "workflow-hook-token-never-copied";

function makeFixture() {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t13z-copy-"));
  onTestFinished(() => NodeFS.rmSync(root, { recursive: true, force: true }));
  const paths = {
    fromState: NodePath.join(root, "home", ".t3", "userdata"),
    toState: NodePath.join(root, "home", ".t13z", "userdata"),
    fromProfile: NodePath.join(root, "home", "Library", "Application Support", "t3code-v2"),
    toProfile: NodePath.join(root, "home", "Library", "Application Support", "t13zcode"),
    launchAgents: NodePath.join(root, "home", "Library", "LaunchAgents"),
  };
  const write = (dir: string, rel: string, content: string) => {
    const file = NodePath.join(dir, rel);
    NodeFS.mkdirSync(NodePath.dirname(file), { recursive: true });
    NodeFS.writeFileSync(file, content);
  };

  // Rows land in the -wal only, so a copy that drops it loses the thread.
  const build = NodePath.join(root, "build");
  NodeFS.mkdirSync(build);
  const db = new NodeSqlite.DatabaseSync(NodePath.join(build, "statev2.sqlite"));
  // The official app deletes without secure delete, so this row stays in a free page.
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA secure_delete = OFF;
    CREATE TABLE notes (id TEXT PRIMARY KEY, body TEXT);
    INSERT INTO notes VALUES ('deleted', '${DELETED_CREDENTIAL}');
    PRAGMA wal_checkpoint(TRUNCATE);
    DELETE FROM notes;
  `);
  db.exec(`
    CREATE TABLE auth_sessions (session_id TEXT PRIMARY KEY, subject TEXT NOT NULL);
    CREATE TABLE auth_pairing_links (id TEXT PRIMARY KEY, credential TEXT NOT NULL UNIQUE);
    CREATE TABLE auth_connect_devices (proof_key_thumbprint TEXT PRIMARY KEY);
    CREATE TABLE peer_environment_links (environment_id TEXT PRIMARY KEY, secret_name TEXT NOT NULL);
    CREATE TABLE scheduled_tasks (
      task_id TEXT PRIMARY KEY,
      enabled INTEGER NOT NULL,
      next_run_at TEXT,
      webhook_token TEXT,
      webhook_secret TEXT
    );
    CREATE TABLE workflow_hooks (hook_id TEXT PRIMARY KEY, token TEXT NOT NULL);
    CREATE TABLE workflow_runs (run_id TEXT PRIMARY KEY, status TEXT NOT NULL);
    CREATE TABLE scheduled_task_webhook_deliveries (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL REFERENCES scheduled_tasks(task_id) ON DELETE CASCADE
    );
    CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT PRIMARY KEY, title TEXT);
    CREATE TABLE orchestration_v2_projection_runs (run_id TEXT PRIMARY KEY, thread_id TEXT, status TEXT);
    PRAGMA wal_autocheckpoint = 0;
    INSERT INTO auth_sessions VALUES ('session-1', 'owner');
    INSERT INTO auth_pairing_links VALUES ('link-1', '${PAIRING_CREDENTIAL}');
    INSERT INTO auth_connect_devices VALUES ('thumb-1');
    INSERT INTO peer_environment_links VALUES ('env-remote', 'peer-link-abc');
    INSERT INTO scheduled_tasks VALUES ('task-1', 1, '2026-12-01T00:00:00Z', '${WEBHOOK_TOKEN}', 'hmac');
    INSERT INTO workflow_hooks VALUES ('hook-1', '${HOOK_TOKEN}');
    INSERT INTO workflow_runs VALUES ('wrun-1', 'completed');
    INSERT INTO scheduled_task_webhook_deliveries VALUES ('delivery-1', 'task-1');
    INSERT INTO orchestration_v2_projection_threads VALUES ('thread-1', 'Kept thread');
    INSERT INTO orchestration_v2_projection_runs VALUES ('run-1', 'thread-1', 'completed');
  `);
  NodeFS.mkdirSync(paths.fromState, { recursive: true });
  for (const suffix of ["", "-wal", "-shm"]) {
    NodeFS.copyFileSync(
      NodePath.join(build, `statev2.sqlite${suffix}`),
      NodePath.join(paths.fromState, `statev2.sqlite${suffix}`),
    );
  }
  db.close();
  NodeFS.rmSync(build, { recursive: true });

  write(paths.fromState, "settings.json", '{"defaultThreadEnvMode":"worktree"}');
  write(paths.fromState, "client-settings.json", '{"fontSizeCode":15}');
  write(
    paths.fromState,
    "desktop-settings.json",
    JSON.stringify({
      mainWindowBounds: { x: 1, y: 2, width: 1200, height: 800 },
      serverExposureMode: "network-accessible",
      tailscaleServeEnabled: true,
      updateChannel: "nightly",
    }),
  );
  write(paths.fromState, "keybindings.json", "[]");
  write(paths.fromState, "environment-id", "environment-1");
  write(paths.fromState, "attachments/thread-1/image.png", "png-bytes");
  write(paths.fromState, "themes/custom.json", "{}");
  write(paths.fromState, "providers/antigravity/profile/state.json", "{}");
  write(paths.fromState, "secrets/issue-tracker-bGluZWFy-token.bin", "linear-token");
  write(paths.fromState, "secrets/secret-request-salt.bin", "salt");
  write(paths.fromState, "secrets/server-signing-key.bin", "signing");
  write(paths.fromState, "secrets/guest-share-signing-key.bin", "guest");
  write(paths.fromState, "secrets/cloud-link-ed25519-key-pair.bin", "cloud");
  write(paths.fromState, "secrets/peer-link-abc.bin", "peer-token");
  NodeFS.chmodSync(NodePath.join(paths.fromState, "secrets"), 0o700);
  write(paths.fromState, "anonymous-id", "anon");
  write(paths.fromState, "server-runtime.json", '{"pid":1,"port":3773}');
  write(paths.fromState, "logs/server.log", "log");
  write(paths.fromState, "clerk/clerk-tokens.json", "{}");
  write(paths.fromState, "server-browser/profiles/a/Cookies", "cookies");
  write(paths.fromState, "state.sqlite", "legacy");
  write(paths.fromState, ".DS_Store", "finder");

  write(paths.fromProfile, "Preferences", '{"partition":{}}');
  write(paths.fromProfile, "Local State", "{}");
  write(paths.fromProfile, "Cookies", "cookies");
  write(paths.fromProfile, "Local Storage/leveldb/000001.log", "storage");
  write(paths.fromProfile, "GPUCache/data_0", "gpu");
  write(paths.fromProfile, ".updaterId", "updater");

  const lines: string[] = [];
  const run = (overrides: Partial<CopyOptions> = {}) =>
    copyT3Data({ ...paths, confineTo: root, log: (line) => lines.push(line), ...overrides });
  const sql = (query: string) => {
    const source = new NodeSqlite.DatabaseSync(NodePath.join(paths.fromState, "statev2.sqlite"));
    source.exec("PRAGMA wal_autocheckpoint = 0");
    source.exec(query);
    source.close();
  };
  return { root, paths, lines, run, write, sql };
}

/** Every file, folder and link under `dir`, with each file's content hash. */
function snapshot(dir: string): Record<string, string> {
  const result: Record<string, string> = {};
  const walk = (current: string) => {
    for (const name of NodeFS.readdirSync(current)) {
      const path = NodePath.join(current, name);
      const rel = NodePath.relative(dir, path);
      const info = NodeFS.lstatSync(path);
      if (info.isSymbolicLink()) result[rel] = `link:${NodeFS.readlinkSync(path)}`;
      else if (info.isDirectory()) {
        result[rel] = `dir:${(info.mode & 0o777).toString(8)}`;
        walk(path);
      } else {
        result[rel] = NodeCrypto.createHash("sha256")
          .update(NodeFS.readFileSync(path))
          .digest("hex");
      }
    }
  };
  walk(dir);
  return result;
}

const readJson = (path: string) => JSON.parse(NodeFS.readFileSync(path, "utf8"));

type Paths = ReturnType<typeof makeFixture>["paths"];

/** Holds an exclusive transaction the way T3 Code's server and background launcher do. */
function holdLock(path: string) {
  NodeFS.mkdirSync(NodePath.dirname(path), { recursive: true });
  const lock = new NodeSqlite.DatabaseSync(path);
  lock.exec("BEGIN EXCLUSIVE");
  return () => lock.close();
}

const launcherLock = (stateDir: string) =>
  NodePath.join(stateDir, "..", "runtime", "service-launcher.lock");

describe("defaultCopyPaths", () => {
  it("reads upstream's folders and writes the fork's", () => {
    expect(defaultCopyPaths("/Users/someone")).toEqual({
      fromState: "/Users/someone/.t3/userdata",
      toState: `/Users/someone/${forkIdentity.stateDirName}/userdata`,
      fromProfile: "/Users/someone/Library/Application Support/t3code-v2",
      toProfile: `/Users/someone/Library/Application Support/${forkIdentity.userDataDirName}`,
      launchAgents: "/Users/someone/Library/LaunchAgents",
    });
  });
});

describe("copyT3Data", () => {
  it("copies everything the fork uses, strips what it must not share, and never changes the source", () => {
    const { paths, run } = makeFixture();
    const sourceBefore = { state: snapshot(paths.fromState), profile: snapshot(paths.fromProfile) };

    const result = run();

    expect({ state: snapshot(paths.fromState), profile: snapshot(paths.fromProfile) }).toEqual(
      sourceBefore,
    );
    expect(result.hashAfter).toEqual(result.hashBefore);
    expect(result.hashBefore.wal).not.toBeNull();

    expect(Object.keys(snapshot(paths.toState)).toSorted()).toEqual(
      [
        "attachments",
        "attachments/thread-1",
        "attachments/thread-1/image.png",
        "client-settings.json",
        "desktop-settings.json",
        "environment-id",
        "keybindings.json",
        "providers",
        "providers/antigravity",
        "providers/antigravity/profile",
        "providers/antigravity/profile/state.json",
        "secrets",
        "secrets/issue-tracker-bGluZWFy-token.bin",
        "secrets/secret-request-salt.bin",
        "settings.json",
        "statev2.sqlite",
        "themes",
        "themes/custom.json",
      ].toSorted(),
    );
    for (const rel of [
      "settings.json",
      "attachments/thread-1/image.png",
      "secrets/secret-request-salt.bin",
    ]) {
      expect(NodeFS.readFileSync(NodePath.join(paths.toState, rel))).toEqual(
        NodeFS.readFileSync(NodePath.join(paths.fromState, rel)),
      );
    }
    expect(NodeFS.statSync(NodePath.join(paths.toState, "secrets")).mode & 0o777).toBe(0o700);
    expect(readJson(NodePath.join(paths.toState, "desktop-settings.json"))).toEqual({
      mainWindowBounds: { x: 1, y: 2, width: 1200, height: 800 },
    });

    const db = new NodeSqlite.DatabaseSync(NodePath.join(paths.toState, "statev2.sqlite"), {
      readOnly: true,
    });
    const count = (table: string) =>
      Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n);
    expect({
      threads: count("orchestration_v2_projection_threads"),
      sessions: count("auth_sessions"),
      pairingLinks: count("auth_pairing_links"),
      connectDevices: count("auth_connect_devices"),
      peerLinks: count("peer_environment_links"),
      deliveries: count("scheduled_task_webhook_deliveries"),
      hooks: count("workflow_hooks"),
    }).toEqual({
      threads: 1,
      sessions: 0,
      pairingLinks: 0,
      connectDevices: 0,
      peerLinks: 0,
      deliveries: 0,
      hooks: 0,
    });
    expect(db.prepare("SELECT * FROM scheduled_tasks").all()).toEqual([
      {
        task_id: "task-1",
        enabled: 0,
        next_run_at: null,
        webhook_token: null,
        webhook_secret: null,
      },
    ]);
    db.close();
    const sourceFiles = ["statev2.sqlite", "statev2.sqlite-wal"].map((file) =>
      NodeFS.readFileSync(NodePath.join(paths.fromState, file)),
    );
    for (const secret of [PAIRING_CREDENTIAL, DELETED_CREDENTIAL, WEBHOOK_TOKEN, HOOK_TOKEN]) {
      expect(sourceFiles.some((content) => content.includes(secret))).toBe(true);
      for (const file of NodeFS.readdirSync(paths.toState)) {
        const path = NodePath.join(paths.toState, file);
        if (NodeFS.statSync(path).isFile()) {
          expect(NodeFS.readFileSync(path).includes(secret), `${secret} in ${file}`).toBe(false);
        }
      }
    }
    expect(result.peerSecretsRemoved).toBe(1);
    expect(result.pausedTasks).toBe(1);
    expect(result.problems).toEqual([]);
    expect(result.plan.linksKept).toEqual([]);
    // The lock probes never create the files they look for.
    expect(NodeFS.existsSync(NodePath.join(paths.fromState, "..", "runtime"))).toBe(false);

    expect(Object.keys(snapshot(paths.toProfile))).toEqual(["Preferences"]);
    expect(
      NodeFS.existsSync(NodePath.join(NodePath.dirname(paths.toState), ".userdata.copying")),
    ).toBe(false);
  });

  it("writes nothing on a dry run and prints the plan", () => {
    const { root, lines, run } = makeFixture();
    const before = snapshot(root);

    const result = run({ dryRun: true });

    expect(snapshot(root)).toEqual(before);
    expect(result.hashAfter).toBeUndefined();
    const output = lines.join("\n");
    expect(output).toContain("Dry run: nothing will be written.");
    expect(result.plan.stateLeftBehind.map((entry) => entry.name)).toEqual([
      ".DS_Store",
      "anonymous-id",
      "clerk",
      "logs",
      "server-browser",
      "server-runtime.json",
      "state.sqlite",
    ]);
    expect(result.plan.secretsStripped.map((entry) => entry.name)).toEqual([
      "cloud-link-ed25519-key-pair.bin",
      "guest-share-signing-key.bin",
      "server-signing-key.bin",
    ]);
    expect(result.plan.profileCopied.map((entry) => entry.name)).toEqual(["Preferences"]);
    for (const expected of [
      "statev2.sqlite-wal",
      "auth_sessions",
      "  clerk  ",
      "serverExposureMode",
    ]) {
      expect(output).toContain(expected);
    }
  });

  it.each([
    {
      label: "T3 Code's server holds its lock",
      setUp: (paths: Paths) => holdLock(NodePath.join(paths.fromState, "server-owner.sqlite")),
      message: /T3 Code server .* is using/,
    },
    {
      label: "t13z Code's server holds its lock",
      setUp: (paths: Paths) => holdLock(NodePath.join(paths.toState, "server-owner.sqlite")),
      message: /t13z Code server .* is using/,
    },
    {
      label: "T3 Code's server lock cannot be read",
      setUp: (paths: Paths) => {
        NodeFS.writeFileSync(
          NodePath.join(paths.fromState, "server-owner.sqlite"),
          "not a database ".repeat(20),
        );
        return () => {};
      },
      message: /Could not tell whether a T3 Code server is using/,
    },
    {
      label: "T3 Code's background service runs",
      setUp: (paths: Paths) => holdLock(launcherLock(paths.fromState)),
      message: /T3 Code's background service is running .* Stop the background service first/,
    },
    {
      label: "t13z Code's background service runs",
      setUp: (paths: Paths) => holdLock(launcherLock(paths.toState)),
      message: /t13z Code's background service is running/,
    },
    {
      label: "T3 Code's background service is installed with launchd",
      setUp: (paths: Paths) => {
        NodeFS.mkdirSync(paths.launchAgents, { recursive: true });
        NodeFS.writeFileSync(
          NodePath.join(paths.launchAgents, "com.t3tools.t3code.service.plist"),
          "",
        );
        return () => {};
      },
      message:
        /T3 Code's background service is installed .* Turn the background service off in T3 Code's settings/,
    },
    {
      label: "t13z Code's background service is installed with launchd",
      setUp: (paths: Paths) => {
        NodeFS.mkdirSync(paths.launchAgents, { recursive: true });
        NodeFS.writeFileSync(
          NodePath.join(paths.launchAgents, `${forkIdentity.bundleId}.service.plist`),
          "",
        );
        return () => {};
      },
      message: /t13z Code's background service is installed/,
    },
    {
      label: "T3 Code's window lock names another host",
      setUp: (paths: Paths) => {
        NodeFS.symlinkSync(
          "Old-Mac-Name.local-321",
          NodePath.join(paths.fromProfile, "SingletonLock"),
        );
        return () => {};
      },
      message: /T3 Code may be open.*may be stale.*Open T3 Code once and quit it/s,
    },
    {
      label: "T3 Code's window is open",
      setUp: (paths: Paths) => {
        NodeFS.symlinkSync(
          `${NodeOS.hostname()}-${process.pid}`,
          NodePath.join(paths.fromProfile, "SingletonLock"),
        );
        return () => {};
      },
      message: /T3 Code is open/,
    },
  ])("refuses when $label and writes nothing", ({ setUp, message }) => {
    const { paths, run } = makeFixture();
    const release = setUp(paths);
    try {
      expect(() => run()).toThrow(CopyRefusedError);
      expect(() => run()).toThrow(message);
    } finally {
      release();
    }
    expect(NodeFS.existsSync(NodePath.join(paths.toState, "statev2.sqlite"))).toBe(false);
    expect(
      NodeFS.existsSync(NodePath.join(NodePath.dirname(paths.toState), ".userdata.copying")),
    ).toBe(false);
    expect(NodeFS.existsSync(paths.toProfile)).toBe(false);
  });

  it("probes a free background-service lock without changing it", () => {
    const { paths, run } = makeFixture();
    holdLock(launcherLock(paths.fromState))();
    const runtime = NodePath.dirname(launcherLock(paths.fromState));
    const before = snapshot(runtime);

    run();

    expect(snapshot(runtime)).toEqual(before);
  });

  it("warns about work T3 Code left unfinished", () => {
    const { lines, run, sql } = makeFixture();
    sql(`INSERT INTO workflow_runs VALUES ('wrun-2', 'waiting');
         INSERT INTO orchestration_v2_projection_runs VALUES ('run-2', 'thread-1', 'running');`);

    const result = run();

    expect(result.unfinishedWorkflowRuns).toBe(1);
    expect(result.unfinishedThreads).toBe(1);
    expect(lines.join("\n")).toContain("1 thread(s) and 1 workflow run(s) had work queued");
  });

  it("warns, without changing anything, when a setting names T3 Code's folder", () => {
    const { paths, lines, run, write } = makeFixture();
    const t3Root = NodePath.dirname(paths.fromState);
    const settings = `{"worktreesDir":"${t3Root}/worktrees","other":"${t3Root}x"}`;
    write(paths.fromState, "settings.json", settings);

    run({ dryRun: true });
    expect(lines.filter((line) => line.startsWith("Warning: settings.json names"))).toHaveLength(1);
    expect(lines.some((line) => line.startsWith("Warning: client-settings.json"))).toBe(false);

    lines.length = 0;
    run();
    expect(lines.filter((line) => line.startsWith("Warning: settings.json names"))).toHaveLength(1);
    expect(NodeFS.readFileSync(NodePath.join(paths.toState, "settings.json"), "utf8")).toBe(
      settings,
    );
  });

  it("ignores a single-instance lock left by a crash", () => {
    const { paths, run } = makeFixture();
    NodeFS.symlinkSync(
      `${NodeOS.hostname()}-12345`,
      NodePath.join(paths.fromProfile, "SingletonLock"),
    );

    run({ probe: { hostname: NodeOS.hostname(), isProcessAlive: () => false } });

    expect(NodeFS.existsSync(NodePath.join(paths.toState, "statev2.sqlite"))).toBe(true);
  });

  it("copies a linked source folder instead of linking to it", () => {
    const { root, paths, run } = makeFixture();
    const link = NodePath.join(root, "linked-userdata");
    NodeFS.symlinkSync(paths.fromState, link);
    const sourceBefore = snapshot(paths.fromState);

    run({ fromState: link });

    expect(NodeFS.lstatSync(paths.toState).isDirectory()).toBe(true);
    expect(NodeFS.lstatSync(NodePath.join(paths.toState, "statev2.sqlite")).isFile()).toBe(true);
    expect(snapshot(paths.fromState)).toEqual(sourceBefore);
  });

  it("refuses to write the copy through a linked database file", () => {
    const { root, paths, run } = makeFixture();
    const wal = NodePath.join(paths.fromState, "statev2.sqlite-wal");
    const elsewhere = NodePath.join(root, "elsewhere-wal");
    NodeFS.renameSync(wal, elsewhere);
    NodeFS.symlinkSync(elsewhere, wal);
    const before = snapshot(root);

    expect(() => run()).toThrow(CopyRefusedError);
    expect(() => run()).toThrow(/statev2.sqlite-wal is a link .* the copy writes there/);
    expect(snapshot(root)).toEqual(before);
  });

  it("refuses a link into T3 Code's folder and leaves the source and the link's target untouched", () => {
    const { root, paths, run } = makeFixture();
    const shared = NodePath.join(paths.fromState, "..", "shared");
    NodeFS.mkdirSync(shared);
    NodeFS.renameSync(NodePath.join(paths.fromState, "secrets"), NodePath.join(shared, "secrets"));
    NodeFS.symlinkSync("../shared/secrets", NodePath.join(paths.fromState, "secrets"));
    NodeFS.mkdirSync(NodePath.join(shared, "themes"));
    NodeFS.symlinkSync(
      NodePath.join(shared, "themes"),
      NodePath.join(paths.fromState, "providers", "linked-themes"),
    );
    const before = snapshot(root);

    expect(() => run()).toThrow(CopyRefusedError);
    expect(() => run()).toThrow(/secrets is a link/);
    expect(() => run()).toThrow(/providers\/linked-themes is a link .* own folders/);
    expect(snapshot(root)).toEqual(before);

    const dryRun = run({ dryRun: true });
    expect(dryRun.problems).toHaveLength(2);
    expect(snapshot(root)).toEqual(before);
  });

  it("refuses a link whose chain passes through a link that leads nowhere", () => {
    const { root, paths, run } = makeFixture();
    const hop = NodePath.join(root, "ext", "hop");
    NodeFS.mkdirSync(NodePath.dirname(hop));
    NodeFS.symlinkSync(NodePath.join(paths.fromState, "..", "newfile"), hop);
    NodeFS.symlinkSync(hop, NodePath.join(paths.fromState, "providers", "x"));
    const before = snapshot(root);

    expect(() => run()).toThrow(/providers\/x is a link .* leads nowhere/);
    expect(snapshot(root)).toEqual(before);
  });

  it("refuses a linked secret even when it leads outside both apps' folders", () => {
    const { root, paths, run, write } = makeFixture();
    write(root, "elsewhere/token.bin", "token");
    NodeFS.symlinkSync(
      NodePath.join(root, "elsewhere", "token.bin"),
      NodePath.join(paths.fromState, "secrets", "shared-token.bin"),
    );
    const before = snapshot(root);

    expect(() => run()).toThrow(/secrets\/shared-token.bin is a link .* share that secret/);
    expect(snapshot(root)).toEqual(before);
  });

  it("keeps a link that leads outside both apps' folders and lists it", () => {
    const { root, paths, lines, run, write } = makeFixture();
    const gemini = NodePath.join(root, "home", ".gemini", "config");
    write(gemini, "settings.json", "{}");
    const link = NodePath.join(paths.fromState, "providers", "antigravity", "profile", "config");
    NodeFS.symlinkSync(gemini, link);
    const realGemini = NodeFS.realpathSync(gemini);

    const dryRun = run({ dryRun: true });
    expect(dryRun.plan.linksKept).toEqual([
      { name: NodePath.join("providers", "antigravity", "profile", "config"), target: realGemini },
    ]);
    expect(lines.join("\n")).toContain(`providers/antigravity/profile/config -> ${realGemini}`);

    const result = run();
    expect(result.problems).toEqual([]);
    expect(
      NodeFS.readlinkSync(
        NodePath.join(paths.toState, "providers", "antigravity", "profile", "config"),
      ),
    ).toBe(gemini);
    expect(lines.join("\n")).toContain(`Kept link providers/antigravity/profile/config`);
  });

  it("refuses when the source has no database", () => {
    const { paths, run } = makeFixture();
    NodeFS.rmSync(NodePath.join(paths.fromState, "statev2.sqlite"));

    expect(() => run()).toThrow(/No T3 Code database/);
    expect(NodeFS.existsSync(paths.toState)).toBe(false);
  });

  it("overwrites an existing target only with --overwrite, keeping the old one aside", () => {
    const { paths, run, write } = makeFixture();
    write(paths.toState, "statev2.sqlite", "earlier t13z database");

    expect(() => run()).toThrow(/already contains a database/);
    expect(NodeFS.readFileSync(NodePath.join(paths.toState, "statev2.sqlite"), "utf8")).toBe(
      "earlier t13z database",
    );

    const result = run({ overwrite: true });

    expect(result.backups).toHaveLength(1);
    expect(NodeFS.readFileSync(NodePath.join(result.backups[0]!, "statev2.sqlite"), "utf8")).toBe(
      "earlier t13z database",
    );
    expect(NodeFS.readFileSync(NodePath.join(paths.toState, "settings.json"), "utf8")).toBe(
      '{"defaultThreadEnvMode":"worktree"}',
    );
  });

  it("moves an existing t13z Code profile aside only with --overwrite", () => {
    const { paths, run, write } = makeFixture();
    write(paths.toProfile, "Preferences", "earlier preferences");

    expect(() => run()).toThrow(/t13zcode already exists/);

    const result = run({ overwrite: true });

    expect(result.backups).toHaveLength(1);
    expect(NodeFS.readFileSync(NodePath.join(result.backups[0]!, "Preferences"), "utf8")).toBe(
      "earlier preferences",
    );
    expect(NodeFS.readFileSync(NodePath.join(paths.toProfile, "Preferences"), "utf8")).toBe(
      '{"partition":{}}',
    );
  });

  it("clears staging folders left by an earlier failed run", () => {
    const { paths, run, write } = makeFixture();
    const stagingState = NodePath.join(NodePath.dirname(paths.toState), ".userdata.copying");
    const stagingProfile = NodePath.join(NodePath.dirname(paths.toProfile), ".t13zcode.copying");
    write(stagingState, "leftover.txt", "old");
    write(stagingProfile, "leftover.txt", "old");

    run();

    expect(NodeFS.existsSync(NodePath.join(paths.toState, "leftover.txt"))).toBe(false);
    expect(NodeFS.existsSync(NodePath.join(paths.toProfile, "leftover.txt"))).toBe(false);
    expect(NodeFS.existsSync(stagingState)).toBe(false);
    expect(NodeFS.existsSync(stagingProfile)).toBe(false);
  });

  it("throws the copy away when the source database changes during it", () => {
    const { paths, run } = makeFixture();

    expect(() =>
      run({
        beforeVerify: () =>
          NodeFS.appendFileSync(NodePath.join(paths.fromState, "statev2.sqlite-wal"), "x"),
      }),
    ).toThrow(/changed while it was being copied/);
    expect(NodeFS.existsSync(paths.toState)).toBe(false);
    expect(NodeFS.readdirSync(NodePath.dirname(paths.toState))).toEqual([]);
  });

  it("refuses any path outside the folder it is confined to before touching it", () => {
    const { root, paths, run } = makeFixture();
    const outside = NodePath.join(root, "..", `${NodePath.basename(root)}-outside`, "userdata");

    expect(() => run({ toState: outside })).toThrow(/lies outside/);
    expect(NodeFS.existsSync(NodePath.dirname(outside))).toBe(false);
    expect(NodeFS.existsSync(paths.toProfile)).toBe(false);
  });

  const runCommand = (root: string, paths: Paths) =>
    NodeChildProcess.spawnSync(
      process.execPath,
      [
        SCRIPT,
        "--from",
        paths.fromState,
        "--to",
        paths.toState,
        "--from-profile",
        paths.fromProfile,
        "--to-profile",
        paths.toProfile,
        "--dry-run",
      ],
      // HOME points into the fixture so a missing flag could never reach a real folder.
      { encoding: "utf8", env: { ...process.env, HOME: root } },
    );

  it("fails a dry run that a real run would refuse, with the reasons last", () => {
    const { root, paths, write } = makeFixture();
    write(paths.toState, "statev2.sqlite", "earlier t13z database");
    const before = snapshot(root);

    const child = runCommand(root, paths);

    expect(child.status).toBe(1);
    expect(child.stdout.trimEnd().split("\n").slice(-2)).toEqual([
      "A real run would refuse now:",
      expect.stringMatching(/already contains a database/),
    ]);
    expect(snapshot(root)).toEqual(before);
  });

  it("runs as a command and prints the dry-run plan", () => {
    const { root, paths } = makeFixture();
    const before = snapshot(root);

    const child = runCommand(root, paths);

    expect(child.stderr).toBe("");
    expect(child.status).toBe(0);
    // The plan names real paths, and the temp folder sits behind a link on macOS.
    const real = (path: string) =>
      NodePath.join(NodeFS.realpathSync(root), NodePath.relative(root, path));
    expect(child.stdout).toContain(`${real(paths.fromState)} -> ${real(paths.toState)}`);
    expect(child.stdout).toContain("Would leave behind in secrets:");
    expect(snapshot(root)).toEqual(before);
  });
});
