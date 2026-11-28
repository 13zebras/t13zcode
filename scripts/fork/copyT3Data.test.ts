// @effect-diagnostics nodeBuiltinImport:off - Builds fake app folders on disk; plain Node matches the script under test.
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

function makeFixture() {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t13z-copy-"));
  onTestFinished(() => NodeFS.rmSync(root, { recursive: true, force: true }));
  const paths = {
    fromState: NodePath.join(root, "home", ".t3", "userdata"),
    toState: NodePath.join(root, "home", ".t13z", "userdata"),
    fromProfile: NodePath.join(root, "home", "Library", "Application Support", "t3code-v2"),
    toProfile: NodePath.join(root, "home", "Library", "Application Support", "t13zcode"),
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
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE auth_sessions (session_id TEXT PRIMARY KEY, subject TEXT NOT NULL);
    CREATE TABLE auth_pairing_links (id TEXT PRIMARY KEY, credential TEXT NOT NULL UNIQUE);
    CREATE TABLE auth_connect_devices (proof_key_thumbprint TEXT PRIMARY KEY);
    CREATE TABLE peer_environment_links (environment_id TEXT PRIMARY KEY, secret_name TEXT NOT NULL);
    CREATE TABLE scheduled_tasks (task_id TEXT PRIMARY KEY);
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
    INSERT INTO scheduled_tasks VALUES ('task-1');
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
  return { root, paths, lines, run, write };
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

describe("defaultCopyPaths", () => {
  it("reads upstream's folders and writes the fork's", () => {
    expect(defaultCopyPaths("/Users/someone")).toEqual({
      fromState: "/Users/someone/.t3/userdata",
      toState: `/Users/someone/${forkIdentity.stateDirName}/userdata`,
      fromProfile: "/Users/someone/Library/Application Support/t3code-v2",
      toProfile: `/Users/someone/Library/Application Support/${forkIdentity.userDataDirName}`,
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
      tasks: count("scheduled_tasks"),
      deliveries: count("scheduled_task_webhook_deliveries"),
    }).toEqual({
      threads: 1,
      sessions: 0,
      pairingLinks: 0,
      connectDevices: 0,
      peerLinks: 0,
      tasks: 0,
      deliveries: 0,
    });
    db.close();
    for (const file of NodeFS.readdirSync(paths.toState)) {
      const path = NodePath.join(paths.toState, file);
      if (NodeFS.statSync(path).isFile()) {
        expect(NodeFS.readFileSync(path).includes(PAIRING_CREDENTIAL)).toBe(false);
      }
    }
    expect(result.peerSecretsRemoved).toBe(1);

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
      setUp: (paths: ReturnType<typeof makeFixture>["paths"]) => {
        const lock = new NodeSqlite.DatabaseSync(
          NodePath.join(paths.fromState, "server-owner.sqlite"),
        );
        lock.exec("BEGIN EXCLUSIVE");
        return () => lock.close();
      },
      message: /T3 Code server .* is using/,
    },
    {
      label: "T13Z Code's server holds its lock",
      setUp: (paths: ReturnType<typeof makeFixture>["paths"]) => {
        NodeFS.mkdirSync(paths.toState, { recursive: true });
        const lock = new NodeSqlite.DatabaseSync(
          NodePath.join(paths.toState, "server-owner.sqlite"),
        );
        lock.exec("BEGIN EXCLUSIVE");
        return () => lock.close();
      },
      message: /T13Z Code server .* is using/,
    },
    {
      label: "T3 Code's window is open",
      setUp: (paths: ReturnType<typeof makeFixture>["paths"]) => {
        NodeFS.symlinkSync(
          `${NodeOS.hostname()}-${process.pid}`,
          NodePath.join(paths.fromProfile, "SingletonLock"),
        );
        return () => {};
      },
      message: /T3 Code is open/,
    },
  ])("refuses while $label and writes nothing", ({ setUp, message }) => {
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
    expect(() => run()).toThrow(/not a regular file/);
    expect(snapshot(root)).toEqual(before);
  });

  it("refuses when the source has no database", () => {
    const { paths, run } = makeFixture();
    NodeFS.rmSync(NodePath.join(paths.fromState, "statev2.sqlite"));

    expect(() => run()).toThrow(/No T3 Code database/);
    expect(NodeFS.existsSync(paths.toState)).toBe(false);
  });

  it("overwrites an existing target only with --overwrite, keeping the old one aside", () => {
    const { paths, run, write } = makeFixture();
    write(paths.toState, "statev2.sqlite", "earlier T13Z database");

    expect(() => run()).toThrow(/already contains a database/);
    expect(NodeFS.readFileSync(NodePath.join(paths.toState, "statev2.sqlite"), "utf8")).toBe(
      "earlier T13Z database",
    );

    const result = run({ overwrite: true });

    expect(result.backups).toHaveLength(1);
    expect(NodeFS.readFileSync(NodePath.join(result.backups[0]!, "statev2.sqlite"), "utf8")).toBe(
      "earlier T13Z database",
    );
    expect(NodeFS.readFileSync(NodePath.join(paths.toState, "settings.json"), "utf8")).toBe(
      '{"defaultThreadEnvMode":"worktree"}',
    );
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

  it("runs as a command and prints the dry-run plan", () => {
    const { root, paths } = makeFixture();
    const before = snapshot(root);

    const child = NodeChildProcess.spawnSync(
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
