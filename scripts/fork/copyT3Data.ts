#!/usr/bin/env node
// @effect-diagnostics nodeBuiltinImport:off globalConsole:off extendsNativeError:off globalDate:off - A one-time copy the owner runs by hand; plain Node keeps every file operation in plain sight.

// Copies the official T3 Code's data into T13Z Code once: `node scripts/fork/copyT3Data.ts --dry-run`.
// The source is only ever read. See FORK.md, "Copying data from T3 Code".

import * as NodeCrypto from "node:crypto";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as NodeSqlite from "node:sqlite";
import * as NodeUtil from "node:util";

import { forkIdentity } from "@t3tools/shared/fork/identity";

const UPSTREAM_STATE_DIR_NAME = ".t3";
const UPSTREAM_USER_DATA_DIR_NAME = "t3code-v2";
const UPSTREAM_LINK_SCHEME = "t3code";
const DATABASE = "statev2.sqlite";
const SERVER_LOCK = "server-owner.sqlite";
const ELECTRON_LOCK = "SingletonLock";

export interface CopyPaths {
  /** T3 Code's state folder, read only. */
  readonly fromState: string;
  readonly toState: string;
  /** T3 Code's Electron profile, read only. */
  readonly fromProfile: string;
  readonly toProfile: string;
}

/** Where both apps keep their data on macOS. Pure, so tests can check it without touching the disk. */
export function defaultCopyPaths(homeDir: string): CopyPaths {
  const appSupport = NodePath.join(homeDir, "Library", "Application Support");
  return {
    fromState: NodePath.join(homeDir, UPSTREAM_STATE_DIR_NAME, "userdata"),
    toState: NodePath.join(homeDir, forkIdentity.stateDirName, "userdata"),
    fromProfile: NodePath.join(appSupport, UPSTREAM_USER_DATA_DIR_NAME),
    toProfile: NodePath.join(appSupport, forkIdentity.userDataDirName),
  };
}

const STATE_LEFT_BEHIND = new Map<string, string>([
  ["server-owner.sqlite", "the official server's ownership lock"],
  ["server-owner.sqlite-journal", "the official server's ownership lock"],
  ["server-runtime.json", "the official server's pid and port"],
  ["state.sqlite", "legacy pre-0.1.0 database; statev2.sqlite already holds its threads"],
  ["state.sqlite-wal", "legacy pre-0.1.0 database"],
  ["state.sqlite-shm", "legacy pre-0.1.0 database"],
  ["state.sqlite-journal", "legacy pre-0.1.0 database"],
  ["logs", "the official app's logs"],
  ["clerk", "cloud sign-in session"],
  ["anonymous-id", "the official app's analytics id"],
  ["saved-environments.json", "remote environments, with tokens only the official app can decrypt"],
  ["connection-catalog.json", "remote environments, with tokens only the official app can decrypt"],
  ["server-browser", "preview browser profiles: cookies and site sign-ins"],
  ["antigravity-tmp", "temporary files"],
  ["cli-command-first-launch", "the official app's `t3` command install marker"],
  ["desktop-last-started-version", "the official app's last started version"],
]);

const SIGNING_KEYS = new Set([
  "server-signing-key",
  "mcp-oauth-signing-key",
  "guest-share-signing-key",
  "asset-access-signing-key",
]);

function strippedSecretReason(name: string): string | undefined {
  if (name.startsWith("cloud-")) return "T3 Connect link";
  if (SIGNING_KEYS.has(name)) return "signs the official server's sessions and links";
  return undefined;
}

/** Why an entry of the state folder stays behind, or `undefined` to copy it. `rel` is relative to the folder. */
function stateLeftBehindReason(rel: string): string | undefined {
  const parts = rel.split(NodePath.sep);
  const name = parts.at(-1) ?? "";
  if (name === ".DS_Store") return "Finder metadata";
  if (parts.length === 1) {
    if (name.startsWith(".v2-import-")) return "an unfinished database import";
    return STATE_LEFT_BEHIND.get(name);
  }
  if (parts.length === 2 && parts[0] === "secrets" && name.endsWith(".bin")) {
    return strippedSecretReason(name.slice(0, -".bin".length));
  }
  return undefined;
}

/** Children before parents, so foreign keys never block a delete. */
const STRIPPED_TABLES: ReadonlyArray<readonly [table: string, reason: string]> = [
  ["auth_sessions", "signed-in browsers, devices and access tokens"],
  ["auth_pairing_links", "pairing links"],
  ["auth_connect_devices", "T3 Connect devices"],
  ["peer_environment_links", "linked environments (their tokens leave the secrets folder too)"],
  ["scheduled_task_webhook_deliveries", "scheduled tasks, which would otherwise run in both apps"],
  ["scheduled_task_webhook_pending", "scheduled tasks"],
  ["scheduled_task_webhook_relay_deliveries", "scheduled tasks"],
  ["scheduled_task_webhook_replay_keys", "scheduled tasks"],
  ["scheduled_tasks", "scheduled tasks"],
];

const STRIPPED_DESKTOP_SETTINGS = [
  "serverExposureMode",
  "tailscaleServeEnabled",
  "tailscaleServePort",
  "updateChannel",
  "updateChannelConfiguredByUser",
];

/** The one profile file worth carrying: Chromium preferences such as the window's zoom and spellcheck languages. */
const PROFILE_COPIED = new Set(["Preferences"]);

const PROFILE_ORIGIN_STORAGE = new Set([
  "Local Storage",
  "IndexedDB",
  "WebStorage",
  "Session Storage",
  "Service Worker",
  "blob_storage",
  "Shared Dictionary",
]);
const PROFILE_NETWORK_STATE = new Set([
  "Cookies",
  "Cookies-journal",
  "Network Persistent State",
  "TransportSecurity",
  "Trust Tokens",
  "Trust Tokens-journal",
  "DIPS",
  "DIPS-wal",
  "Partitions",
]);

function profileLeftBehindReason(name: string): string {
  if (name.startsWith("Singleton")) return "the official app's single-instance lock";
  if (PROFILE_ORIGIN_STORAGE.has(name)) {
    return `web storage of ${UPSTREAM_LINK_SCHEME}://app, which T13Z Code (${forkIdentity.linkScheme}://app) never reads`;
  }
  if (PROFILE_NETWORK_STATE.has(name)) return "cookies, site sessions and network state";
  if (/cache/i.test(name)) return "cache";
  if (name === ".updaterId") return "the official app's updater id";
  if (name === "Local State") return "Chromium state tied to the official app";
  return "not needed by T13Z Code";
}

export interface ProcessProbe {
  readonly hostname: string;
  readonly isProcessAlive: (pid: number) => boolean;
}

const systemProbe: ProcessProbe = {
  hostname: NodeOS.hostname(),
  isProcessAlive: (pid) => {
    try {
      // Signal 0 is delivered to no one; it only asks whether the pid exists.
      process.kill(pid, 0);
      return true;
    } catch (cause) {
      return (cause as NodeJS.ErrnoException).code === "EPERM";
    }
  },
};

const isSqliteBusy = (cause: unknown) =>
  cause instanceof Error &&
  (("errcode" in cause && cause.errcode === 5) ||
    ("code" in cause && cause.code === "SQLITE_BUSY"));

/**
 * A running T3 server (desktop backend, `t3` command or background service) holds an exclusive
 * transaction on `server-owner.sqlite` for its whole life, and the OS drops it when the process
 * dies. A read-only read is refused with SQLITE_BUSY only while it is held. That file holds no data.
 */
export function serverLockState(stateDir: string): "free" | "held" | { unknown: string } {
  const lockPath = NodePath.join(stateDir, SERVER_LOCK);
  if (!NodeFS.existsSync(lockPath)) return "free";
  let db: NodeSqlite.DatabaseSync | undefined;
  try {
    db = new NodeSqlite.DatabaseSync(lockPath, { readOnly: true, timeout: 0 });
    db.prepare("SELECT 1 FROM sqlite_schema").get();
    return "free";
  } catch (cause) {
    return isSqliteBusy(cause) ? "held" : { unknown: String(cause) };
  } finally {
    db?.close();
  }
}

/**
 * Chromium's single-instance lock is a symlink to `<hostname>-<pid>` that the app removes on quit.
 * A crash leaves it behind, so a lock whose pid is gone on this machine is stale.
 */
export function electronLockState(
  profileDir: string,
  probe: ProcessProbe,
): "absent" | "stale" | { held: string } {
  let target: string;
  try {
    target = NodeFS.readlinkSync(NodePath.join(profileDir, ELECTRON_LOCK));
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return "absent";
    return { held: `unreadable lock (${String(cause)})` };
  }
  const dash = target.lastIndexOf("-");
  const host = target.slice(0, dash);
  const pid = Number(target.slice(dash + 1));
  if (dash <= 0 || !Number.isInteger(pid) || pid <= 0 || host !== probe.hostname) {
    return { held: target };
  }
  return probe.isProcessAlive(pid) ? { held: target } : "stale";
}

export class CopyRefusedError extends Error {
  override readonly name = "CopyRefusedError";
}

export interface CopyOptions extends CopyPaths {
  readonly dryRun?: boolean;
  readonly overwrite?: boolean;
  /** When set, every path the run reads or writes must lie inside this folder. Tests pass their temp folder. */
  readonly confineTo?: string;
  readonly log?: (line: string) => void;
  readonly probe?: ProcessProbe;
  /** Test hook between the copy and the source's second hash. */
  readonly beforeVerify?: () => void;
}

export interface PlanEntry {
  readonly name: string;
  readonly bytes: number;
  readonly reason?: string;
}

export interface CopyPlan {
  readonly stateCopied: ReadonlyArray<PlanEntry>;
  readonly stateLeftBehind: ReadonlyArray<PlanEntry>;
  readonly secretsStripped: ReadonlyArray<PlanEntry>;
  readonly profileCopied: ReadonlyArray<PlanEntry>;
  readonly profileLeftBehind: ReadonlyArray<PlanEntry>;
}

export interface CopyResult {
  readonly plan: CopyPlan;
  readonly hashBefore: SourceHashes;
  readonly hashAfter?: SourceHashes;
  readonly strippedRows: ReadonlyArray<{ readonly table: string; readonly rows: number }>;
  readonly peerSecretsRemoved: number;
  readonly unfinishedThreads: number;
  readonly backups: ReadonlyArray<string>;
}

interface SourceHashes {
  readonly database: string;
  readonly wal: string | null;
}

const isInside = (root: string, candidate: string) => {
  const rel = NodePath.relative(root, candidate);
  return rel !== "" && !rel.startsWith("..") && !NodePath.isAbsolute(rel);
};
const overlaps = (a: string, b: string) => a === b || isInside(a, b) || isInside(b, a);

/** Resolves symlinks in the deepest part of `path` that exists, so a linked folder cannot hide an overlap. */
function realPath(path: string): string {
  const absolute = NodePath.resolve(path);
  const parent = NodePath.dirname(absolute);
  if (NodeFS.existsSync(absolute)) return NodeFS.realpathSync(absolute);
  return parent === absolute
    ? absolute
    : NodePath.join(realPath(parent), NodePath.basename(absolute));
}

/** Files the copy writes to. A link would be copied as a link and writes would reach its target. */
const WRITTEN_IN_COPY = [DATABASE, `${DATABASE}-wal`, `${DATABASE}-shm`, "desktop-settings.json"];

function assertRegularFile(path: string) {
  const info = NodeFS.lstatSync(path, { throwIfNoEntry: false });
  if (info !== undefined && !info.isFile()) {
    throw new CopyRefusedError(
      `${path} is not a regular file, so the copy would write through it.`,
    );
  }
}

const readDirectory = (dir: string) => (NodeFS.existsSync(dir) ? NodeFS.readdirSync(dir) : []);

function sizeOf(path: string): number {
  const info = NodeFS.lstatSync(path);
  if (!info.isDirectory()) return info.size;
  return NodeFS.readdirSync(path).reduce(
    (total, child) => total + sizeOf(NodePath.join(path, child)),
    0,
  );
}

function sha256(path: string): string | null {
  if (!NodeFS.existsSync(path)) return null;
  const hash = NodeCrypto.createHash("sha256");
  const fd = NodeFS.openSync(path, "r");
  try {
    const buffer = Buffer.alloc(1 << 20);
    let read = NodeFS.readSync(fd, buffer);
    while (read > 0) {
      hash.update(buffer.subarray(0, read));
      read = NodeFS.readSync(fd, buffer);
    }
  } finally {
    NodeFS.closeSync(fd);
  }
  return hash.digest("hex");
}

const hashSource = (fromState: string): SourceHashes => ({
  database: sha256(NodePath.join(fromState, DATABASE)) ?? "missing",
  wal: sha256(NodePath.join(fromState, `${DATABASE}-wal`)),
});

function planCopy(paths: CopyPaths): CopyPlan {
  const entry = (dir: string, name: string, reason?: string): PlanEntry => ({
    name,
    bytes: sizeOf(NodePath.join(dir, name)),
    ...(reason === undefined ? {} : { reason }),
  });
  const stateCopied: PlanEntry[] = [];
  const stateLeftBehind: PlanEntry[] = [];
  for (const name of readDirectory(paths.fromState).toSorted()) {
    const reason = stateLeftBehindReason(name);
    (reason === undefined ? stateCopied : stateLeftBehind).push(
      entry(paths.fromState, name, reason),
    );
  }
  const secretsDir = NodePath.join(paths.fromState, "secrets");
  const secretsStripped = readDirectory(secretsDir)
    .toSorted()
    .flatMap((name) => {
      const reason = stateLeftBehindReason(NodePath.join("secrets", name));
      return reason === undefined ? [] : [entry(secretsDir, name, reason)];
    });
  const profileCopied: PlanEntry[] = [];
  const profileLeftBehind: PlanEntry[] = [];
  for (const name of readDirectory(paths.fromProfile).toSorted()) {
    if (PROFILE_COPIED.has(name)) profileCopied.push(entry(paths.fromProfile, name));
    else profileLeftBehind.push(entry(paths.fromProfile, name, profileLeftBehindReason(name)));
  }
  return { stateCopied, stateLeftBehind, secretsStripped, profileCopied, profileLeftBehind };
}

const formatBytes = (bytes: number) =>
  bytes < 1024
    ? `${bytes} B`
    : bytes < 1024 ** 2
      ? `${(bytes / 1024).toFixed(1)} KB`
      : bytes < 1024 ** 3
        ? `${(bytes / 1024 ** 2).toFixed(1)} MB`
        : `${(bytes / 1024 ** 3).toFixed(2)} GB`;

function formatPlan(plan: CopyPlan, dryRun: boolean): string[] {
  const verb = dryRun ? "Would" : "Will";
  const list = (entries: ReadonlyArray<PlanEntry>) =>
    entries.length === 0
      ? ["  (nothing)"]
      : entries.map(
          (item) =>
            `  ${item.name}  ${formatBytes(item.bytes)}${item.reason ? `  - ${item.reason}` : ""}`,
        );
  return [
    `${verb} copy from the state folder:`,
    ...list(plan.stateCopied),
    `${verb} leave behind in the state folder:`,
    ...list(plan.stateLeftBehind),
    `${verb} leave behind in secrets:`,
    ...list(plan.secretsStripped),
    `${verb} empty these tables in the copy of ${DATABASE}:`,
    ...STRIPPED_TABLES.map(([table, reason]) => `  ${table}  - ${reason}`),
    `${verb} remove from the copy of desktop-settings.json: ${STRIPPED_DESKTOP_SETTINGS.join(", ")}`,
    `${verb} copy from the Electron profile:`,
    ...list(plan.profileCopied),
    `${verb} leave behind in the Electron profile:`,
    ...list(plan.profileLeftBehind),
  ];
}

/** Empties the stripped tables in the target's copy of the database, which is ours to write. */
function stripDatabase(databasePath: string) {
  const db = new NodeSqlite.DatabaseSync(databasePath);
  try {
    // Overwrites deleted rows instead of leaving their tokens in free pages.
    db.exec("PRAGMA secure_delete = ON");
    const tables = new Set(
      db
        .prepare("SELECT name FROM sqlite_schema WHERE type = 'table'")
        .all()
        .map((row) => String(row.name)),
    );
    const peerSecrets = tables.has("peer_environment_links")
      ? db
          .prepare("SELECT secret_name FROM peer_environment_links")
          .all()
          .map((row) => String(row.secret_name))
      : [];
    const strippedRows: Array<{ table: string; rows: number }> = [];
    db.exec("BEGIN IMMEDIATE");
    try {
      for (const [table] of STRIPPED_TABLES) {
        if (!tables.has(table)) continue;
        const counted = db.prepare(`SELECT COUNT(*) AS n FROM "${table}"`).get();
        db.prepare(`DELETE FROM "${table}"`).run();
        strippedRows.push({ table, rows: Number(counted?.n ?? 0) });
      }
      db.exec("COMMIT");
    } catch (cause) {
      db.exec("ROLLBACK");
      throw cause;
    }
    const unfinished = tables.has("orchestration_v2_projection_runs")
      ? db
          .prepare(
            `SELECT COUNT(DISTINCT thread_id) AS n FROM orchestration_v2_projection_runs
             WHERE status IN ('queued', 'preparing', 'starting', 'running', 'waiting')`,
          )
          .get()
      : undefined;
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    return { strippedRows, peerSecrets, unfinishedThreads: Number(unfinished?.n ?? 0) };
  } finally {
    db.close();
  }
}

function stripDesktopSettings(path: string): boolean {
  if (!NodeFS.existsSync(path)) return true;
  let document: Record<string, unknown>;
  try {
    document = JSON.parse(NodeFS.readFileSync(path, "utf8"));
  } catch {
    return false;
  }
  for (const key of STRIPPED_DESKTOP_SETTINGS) delete document[key];
  NodeFS.writeFileSync(path, `${JSON.stringify(document, null, 2)}\n`);
  return true;
}

const copyOptions = {
  recursive: true,
  errorOnExist: true,
  force: false,
  preserveTimestamps: true,
  verbatimSymlinks: true,
  // APFS clones the files instead of duplicating their bytes; other file systems copy.
  mode: NodeFS.constants.COPYFILE_FICLONE,
} as const;

const isNonEmptyDirectory = (path: string) =>
  NodeFS.existsSync(path) &&
  (!NodeFS.statSync(path).isDirectory() || readDirectory(path).length > 0);

export function copyT3Data(options: CopyOptions): CopyResult {
  const log = options.log ?? ((line: string) => console.log(line));
  const probe = options.probe ?? systemProbe;
  const fromState = realPath(options.fromState);
  const toState = realPath(options.toState);
  const fromProfile = realPath(options.fromProfile);
  const toProfile = realPath(options.toProfile);
  const stagingState = NodePath.join(
    NodePath.dirname(toState),
    `.${NodePath.basename(toState)}.copying`,
  );
  const stagingProfile = NodePath.join(
    NodePath.dirname(toProfile),
    `.${NodePath.basename(toProfile)}.copying`,
  );

  if (options.confineTo !== undefined) {
    const root = realPath(options.confineTo);
    for (const path of [fromState, toState, fromProfile, toProfile, stagingState, stagingProfile]) {
      if (!isInside(root, path)) throw new Error(`${path} lies outside ${root}`);
    }
  }
  for (const source of [fromState, fromProfile]) {
    for (const target of [toState, toProfile]) {
      if (overlaps(source, target)) {
        throw new CopyRefusedError(`Source ${source} and target ${target} overlap.`);
      }
    }
  }
  if (!NodeFS.existsSync(NodePath.join(fromState, DATABASE))) {
    throw new CopyRefusedError(`No T3 Code database at ${NodePath.join(fromState, DATABASE)}.`);
  }

  for (const name of WRITTEN_IN_COPY) assertRegularFile(NodePath.join(fromState, name));

  const problems: string[] = [];
  for (const [dir, app] of [
    [fromState, "T3 Code"],
    [toState, "T13Z Code"],
  ] as const) {
    const state = serverLockState(dir);
    if (state === "held") {
      problems.push(
        `A ${app} server (the app, the \`t3\` command or its background service) is using ${dir}. Quit it first.`,
      );
    } else if (state !== "free") {
      problems.push(
        `Could not tell whether a ${app} server is using ${dir} (${state.unknown}). Open ${app} once, quit it, and retry.`,
      );
    }
  }
  for (const [dir, app] of [
    [fromProfile, "T3 Code"],
    [toProfile, "T13Z Code"],
  ] as const) {
    const state = electronLockState(dir, probe);
    if (state === "stale")
      log(`Note: ${dir} has a stale ${ELECTRON_LOCK} from a crash; ignoring it.`);
    else if (state !== "absent") {
      problems.push(`${app} is open (${ELECTRON_LOCK} -> ${state.held} in ${dir}). Quit it first.`);
    }
  }
  if (!options.overwrite) {
    for (const target of [toState, toProfile]) {
      if (!isNonEmptyDirectory(target)) continue;
      const what = NodeFS.existsSync(NodePath.join(target, DATABASE))
        ? `${target} already contains a database`
        : `${target} already exists`;
      problems.push(
        `${what}. Pass --overwrite to move it aside to a .before-copy folder and copy anyway.`,
      );
    }
  }
  if (problems.length > 0 && !options.dryRun) throw new CopyRefusedError(problems.join("\n"));

  const hashBefore = hashSource(fromState);
  const plan = planCopy({ fromState, toState, fromProfile, toProfile });
  log(`${options.dryRun ? "Dry run: nothing will be written." : "Copying T3 Code data."}`);
  log(`State folder:     ${fromState} -> ${toState}`);
  log(`Electron profile: ${fromProfile} -> ${toProfile}`);
  log(`${DATABASE} SHA-256 before: ${hashBefore.database}`);
  log(`${DATABASE}-wal SHA-256 before: ${hashBefore.wal ?? "no -wal file"}`);
  for (const line of formatPlan(plan, options.dryRun === true)) log(line);
  if (options.dryRun) {
    if (problems.length > 0) log(`A real run would refuse now:\n${problems.join("\n")}`);
    return {
      plan,
      hashBefore,
      strippedRows: [],
      peerSecretsRemoved: 0,
      unfinishedThreads: 0,
      backups: [],
    };
  }

  const removeStaging = () => {
    NodeFS.rmSync(stagingState, { recursive: true, force: true });
    NodeFS.rmSync(stagingProfile, { recursive: true, force: true });
  };
  removeStaging();
  try {
    NodeFS.mkdirSync(NodePath.dirname(toState), { recursive: true });
    NodeFS.mkdirSync(NodePath.dirname(toProfile), { recursive: true });
    NodeFS.cpSync(fromState, stagingState, {
      ...copyOptions,
      filter: (source) => stateLeftBehindReason(NodePath.relative(fromState, source)) === undefined,
    });
    const stripped = stripDatabase(NodePath.join(stagingState, DATABASE));
    let peerSecretsRemoved = 0;
    for (const name of stripped.peerSecrets) {
      if (name === "" || /[/\\\0]/.test(name)) continue;
      const secret = NodePath.join(stagingState, "secrets", `${name}.bin`);
      if (!NodeFS.lstatSync(secret, { throwIfNoEntry: false })) continue;
      NodeFS.rmSync(secret);
      peerSecretsRemoved += 1;
    }
    if (!stripDesktopSettings(NodePath.join(stagingState, "desktop-settings.json"))) {
      log("Note: desktop-settings.json could not be read, so it was copied unchanged.");
    }
    const staged: Array<readonly [staging: string, target: string]> = [[stagingState, toState]];
    if (plan.profileCopied.length > 0) {
      NodeFS.mkdirSync(stagingProfile, { mode: 0o700 });
      staged.push([stagingProfile, toProfile]);
    }
    for (const item of plan.profileCopied) {
      NodeFS.cpSync(
        NodePath.join(fromProfile, item.name),
        NodePath.join(stagingProfile, item.name),
        copyOptions,
      );
    }

    options.beforeVerify?.();
    const hashAfter = hashSource(fromState);
    log(`${DATABASE} SHA-256 after:  ${hashAfter.database}`);
    log(`${DATABASE}-wal SHA-256 after:  ${hashAfter.wal ?? "no -wal file"}`);
    if (hashAfter.database !== hashBefore.database || hashAfter.wal !== hashBefore.wal) {
      throw new Error(
        `The T3 Code database changed while it was being copied, so the copy may be inconsistent and was thrown away. Is T3 Code running? Nothing was put in place.`,
      );
    }

    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backups: string[] = [];
    for (const [staging, target] of staged) {
      if (NodeFS.existsSync(target)) {
        if (isNonEmptyDirectory(target)) {
          const backup = `${target}.before-copy-${stamp}`;
          NodeFS.renameSync(target, backup);
          backups.push(backup);
        } else {
          NodeFS.rmdirSync(target);
        }
      }
      NodeFS.renameSync(staging, target);
    }

    const copiedBytes = plan.stateCopied.reduce((total, item) => total + item.bytes, 0);
    log(
      `Done. Copied ${plan.stateCopied.length} entries (${formatBytes(copiedBytes)} before stripping) and ${plan.profileCopied.length} profile file(s).`,
    );
    for (const { table, rows } of stripped.strippedRows) log(`  Emptied ${table}: ${rows} row(s)`);
    log(`  Left ${plan.secretsStripped.length + peerSecretsRemoved} secret(s) out of the copy.`);
    for (const backup of backups) log(`  Moved the earlier target aside to ${backup}`);
    if (stripped.unfinishedThreads > 0) {
      log(
        `Warning: ${stripped.unfinishedThreads} thread(s) had work queued or running when T3 Code last closed. T13Z Code may resume it on first start, and T3 Code may too when it next opens. Do not open both apps until those threads are settled in one of them.`,
      );
    }
    log("The two apps' data now diverge. Never continue the same thread in both apps at once.");
    return {
      plan,
      hashBefore,
      hashAfter,
      strippedRows: stripped.strippedRows,
      peerSecretsRemoved,
      unfinishedThreads: stripped.unfinishedThreads,
      backups,
    };
  } catch (cause) {
    removeStaging();
    throw cause;
  }
}

const USAGE = `Copies T3 Code's threads, projects and settings into T13Z Code once. T3 Code's data is only read.

Quit both apps first. Run with --dry-run to see the plan.

Options:
  --from <dir>           T3 Code's state folder        (default ~/${UPSTREAM_STATE_DIR_NAME}/userdata)
  --to <dir>             T13Z Code's state folder      (default ~/${forkIdentity.stateDirName}/userdata)
  --from-profile <dir>   T3 Code's Electron profile    (default ~/Library/Application Support/${UPSTREAM_USER_DATA_DIR_NAME})
  --to-profile <dir>     T13Z Code's Electron profile  (default ~/Library/Application Support/${forkIdentity.userDataDirName})
  --dry-run              Print what would be copied and stripped, and write nothing
  --overwrite            Move an existing T13Z Code target aside and copy anyway
  --help`;

if (import.meta.main) {
  const { values } = NodeUtil.parseArgs({
    options: {
      from: { type: "string" },
      to: { type: "string" },
      "from-profile": { type: "string" },
      "to-profile": { type: "string" },
      "dry-run": { type: "boolean", default: false },
      overwrite: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) {
    console.log(USAGE);
  } else {
    const defaults = defaultCopyPaths(NodeOS.homedir());
    try {
      copyT3Data({
        fromState: values.from ?? defaults.fromState,
        toState: values.to ?? defaults.toState,
        fromProfile: values["from-profile"] ?? defaults.fromProfile,
        toProfile: values["to-profile"] ?? defaults.toProfile,
        dryRun: values["dry-run"],
        overwrite: values.overwrite,
      });
    } catch (cause) {
      console.error(
        cause instanceof CopyRefusedError
          ? `Refused:\n${cause.message}`
          : `Failed: ${String(cause)}`,
      );
      process.exitCode = 1;
    }
  }
}
