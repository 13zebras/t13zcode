// @effect-diagnostics nodeBuiltinImport:off - Builds throwaway git repositories; plain Node matches the script under test.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { describe, expect, it, onTestFinished } from "@effect/vitest";

import {
  catalogs,
  extractHosts,
  forkTableFiles,
  gitIn,
  land,
  mergeCatalog,
  parseAddedLines,
  parseNightlyTags,
  preflight,
  sortNightlyTags,
  staleReferences,
} from "./merge-upstream.ts";

describe("nightly tags", () => {
  it("sorts by date, then run number as a number, whatever the version", () => {
    const tags = parseNightlyTags(
      [
        "a1\trefs/tags/v0.1.14-nightly.20261128.9",
        "a2\trefs/tags/v0.1.14-nightly.20261128.10",
        "a3\trefs/tags/v0.1.13-nightly.20261129.1",
        "a4\trefs/tags/v0.2.0-nightly.20261127.99",
        "a5\trefs/tags/v0.1.14",
        "a6\trefs/tags/v0.1.14-preview.20261130.1",
        "a7\trefs/tags/nightly-v0.1.15",
      ].join("\n"),
    );
    expect(sortNightlyTags(tags).map((tag) => tag.name)).toEqual([
      "v0.2.0-nightly.20261127.99",
      "v0.1.14-nightly.20261128.9",
      "v0.1.14-nightly.20261128.10",
      "v0.1.13-nightly.20261129.1",
    ]);
    expect(tags.find((tag) => tag.run === 10)?.object).toBe("a2");
  });
});

const catalog = (entries: ReadonlyArray<readonly [string, string]>) =>
  `{\n${entries.map(([key, value]) => `  "${key}": ${JSON.stringify(value)}`).join(",\n")}\n}\n`;

describe("catalog merge", () => {
  const base = catalog([
    ["a", "A"],
    ["b", "B"],
    ["c", "C"],
  ]);

  it("adds the fork's keys after their neighbour and drops the fork's dropped keys", () => {
    const fork = catalog([
      ["a", "A"],
      ["f1", "F1"],
      ["f2", "F2"],
      ["c", "C"],
    ]);
    const upstream = catalog([
      ["u0", "U0"],
      ["a", "A"],
      ["u1", "U1"],
      ["b", "B"],
      ["c", "C2"],
    ]);
    const result = mergeCatalog({ base, fork, upstream });
    expect(result).toMatchObject({ ok: true, added: ["f1", "f2"], dropped: ["b"] });
    expect(result.ok && result.text).toBe(
      catalog([
        ["u0", "U0"],
        ["a", "A"],
        ["f1", "F1"],
        ["f2", "F2"],
        ["u1", "U1"],
        ["c", "C2"],
      ]),
    );
  });

  it("keeps upstream's bytes, multi-line entries and missing final newline", () => {
    const upstream = '{\n  "a": "A",\n  "j": [\n    "x",\n    { "k": 1 }\n  ],\n  "c":   "C"\n}';
    const fork = catalog([
      ["a", "A"],
      ["b", "B"],
      ["c", "C"],
      ["f", "F"],
    ]);
    const result = mergeCatalog({ base, fork, upstream });
    expect(result.ok && result.text).toBe(
      '{\n  "a": "A",\n  "j": [\n    "x",\n    { "k": 1 }\n  ],\n  "c":   "C",\n  "f": "F"\n}',
    );
  });

  it("takes a key both sides added with the same value once, in upstream's place", () => {
    const fork = catalog([
      ["a", "A"],
      ["b", "B"],
      ["c", "C"],
      ["n", "N"],
    ]);
    const upstream = catalog([
      ["n", "N"],
      ["a", "A"],
      ["b", "B"],
      ["c", "C"],
    ]);
    expect(mergeCatalog({ base, fork, upstream })).toMatchObject({ ok: true, text: upstream });
  });

  it("refuses a key the fork added that upstream now has with another value", () => {
    const fork = catalog([
      ["a", "A"],
      ["b", "B"],
      ["c", "C"],
      ["n", "fork text"],
    ]);
    const upstream = catalog([
      ["a", "A"],
      ["b", "B"],
      ["c", "C"],
      ["n", "upstream text"],
    ]);
    const result = mergeCatalog({ base, fork, upstream });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.refusals[0]).toMatch(/^n: .*different value/);
  });

  it("refuses rather than guesses when the key before a fork key is gone", () => {
    const fork = catalog([
      ["a", "A"],
      ["b", "B"],
      ["f", "F"],
      ["c", "C"],
    ]);
    const upstream = catalog([
      ["a", "A"],
      ["c", "C"],
    ]);
    const result = mergeCatalog({ base, fork, upstream });
    expect(!result.ok && result.refusals).toEqual([
      "f: the key before it in the fork's file, b, is gone",
    ]);
  });

  it("refuses a value the fork and upstream both changed", () => {
    const fork = catalog([
      ["a", "A fork"],
      ["b", "B"],
      ["c", "C"],
    ]);
    const upstream = catalog([
      ["a", "A upstream"],
      ["b", "B"],
      ["c", "C"],
    ]);
    expect(mergeCatalog({ base, fork, upstream }).ok).toBe(false);
  });

  it("gives a language upstream added the fork's English keys", () => {
    const en = {
      base,
      fork: catalog([
        ["a", "A"],
        ["f", "F"],
        ["c", "C"],
      ]),
    };
    const upstream = catalog([
      ["a", "Ą"],
      ["b", "Ḃ"],
      ["c", "Ć"],
    ]);
    const result = mergeCatalog({ ...en, upstream });
    expect(result.ok && result.text).toBe(
      catalog([
        ["a", "Ą"],
        ["f", "F"],
        ["c", "Ć"],
      ]),
    );
  });
});

describe("report helpers", () => {
  it("finds literal URL hosts and skips hosts built from a template", () => {
    const text =
      'fetch("https://API.example.com/v1"); new WebSocket(`wss://relay.example.org:443/ws`); ' +
      "const u = `http://${address}/x`; const v = 'https://user@git.example.net/r.git'; http://[::1]:3000/";
    expect(extractHosts(text).sort()).toEqual(
      ["[::1]", "api.example.com", "git.example.net", "relay.example.org"].sort(),
    );
  });

  it("numbers added lines in the new file", () => {
    const diff = [
      "diff --git a/x.ts b/x.ts",
      "--- a/x.ts",
      "+++ b/x.ts",
      "@@ -3,0 +4,2 @@",
      "+one",
      "+two",
      "@@ -10 +12 @@",
      "-old",
      "+new",
      "--- a/gone.ts",
      "+++ /dev/null",
      "@@ -1 +0,0 @@",
      "-bye",
    ].join("\n");
    expect(parseAddedLines(diff)).toEqual([
      { path: "x.ts", line: 4, text: "one" },
      { path: "x.ts", line: 5, text: "two" },
      { path: "x.ts", line: 12, text: "new" },
    ]);
  });

  it("reports a FORK.md line reference whose line moved, with where it went", () => {
    const files = {
      before: { "a.ts": "one\ntwo\nthree\n", "b.ts": "x\ny\n" },
      after: { "a.ts": "zero\none\ntwo\nthree\n", "b.ts": "x\ny\n" },
    };
    const read = (side: "before" | "after", path: string) =>
      (files[side] as Record<string, string>)[path] ?? null;
    const forkMd = "See `a.ts:2` and `b.ts:2` and `gone.ts:1`.";
    expect(staleReferences(forkMd, forkMd, read)).toEqual([
      { reference: "a.ts:2", was: "two", now: "one", suggestion: 3 },
    ]);
    // Once FORK.md names the new line, the old reference is no longer reported.
    expect(staleReferences(forkMd, "See `a.ts:3` and `b.ts:2`.", read)).toEqual([]);
  });

  it("reads the files of the upstream table only", () => {
    const forkMd = [
      "## Upstream files touched",
      "| File | Reason |",
      "| --- | --- |",
      "| `apps/x.ts` | hook |",
      "## Other",
      "| `not/this.ts` | no |",
    ].join("\n");
    expect(forkTableFiles(forkMd)).toEqual(["apps/x.ts"]);
  });
});

function makeRepos() {
  const root = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t13z-merge-upstream-"));
  const globalConfig = NodePath.join(root, "gitconfig");
  NodeFS.writeFileSync(
    globalConfig,
    "[user]\n\tname = Test\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n",
  );
  // Git must never leave the throwaway root for a real repository: not by walking
  // up from a fixture whose `git init` failed, nor through a variable a hook set.
  const environment = {
    GIT_CONFIG_GLOBAL: globalConfig,
    GIT_CEILING_DIRECTORIES: root,
    GIT_DIR: undefined,
    GIT_WORK_TREE: undefined,
    GIT_INDEX_FILE: undefined,
  };
  const previous = Object.keys(environment).map((name) => [name, process.env[name]] as const);
  const setEnvironment = (name: string, value: string | undefined) => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };
  for (const [name, value] of Object.entries(environment)) setEnvironment(name, value);
  onTestFinished(() => {
    for (const [name, value] of previous) setEnvironment(name, value);
    NodeFS.rmSync(root, { recursive: true, force: true });
  });
  const dir = (name: string) => {
    const path = NodePath.join(root, name);
    NodeFS.mkdirSync(path);
    return { path, git: gitIn(path) };
  };
  const upstream = dir("upstream");
  upstream.git.out(["init", "--quiet"]);
  const commit = (
    repo: { path: string; git: ReturnType<typeof gitIn> },
    file: string,
    message: string,
  ) => {
    NodeFS.writeFileSync(NodePath.join(repo.path, file), `${message}\n`);
    repo.git.out(["add", file]);
    repo.git.out(["commit", "--quiet", "-m", message]);
    return repo.git.out(["rev-parse", "HEAD"]).trim();
  };
  const first = commit(upstream, "up.txt", "first");
  upstream.git.out(["tag", "v0.1.0-nightly.20261127.1"]);
  const origin = dir("origin.git");
  origin.git.out(["init", "--quiet", "--bare"]);
  const fork = dir("fork");
  fork.git.out(["init", "--quiet"]);
  fork.git.out(["remote", "add", "upstream", upstream.path]);
  fork.git.out(["remote", "add", "origin", origin.path]);
  fork.git.out(["fetch", "--quiet", "--no-tags", "upstream", "main"]);
  fork.git.out(["reset", "--quiet", "--hard", first]);
  fork.git.out(["push", "--quiet", "origin", "main"]);
  return { root, upstream, fork, commit };
}

describe("preflight in throwaway repositories", () => {
  it("goes when upstream has a newer nightly, and has nothing to do once main holds it", () => {
    const { upstream, fork, commit } = makeRepos();
    expect(preflight(fork.path)).toMatchObject({ status: "nothing-to-do" });

    const second = commit(upstream, "up.txt", "second");
    upstream.git.out(["tag", "-a", "-m", "annotated", "v0.1.0-nightly.20261128.2"]);
    expect(preflight(fork.path)).toMatchObject({
      status: "go",
      main: fork.git.out(["rev-parse", "main"]).trim(),
      tag: "v0.1.0-nightly.20261128.2",
      commit: second,
      behind: 1,
      branch: "upstream-nightly-20261128.2",
      unfinishedBranches: [],
    });
    expect(fork.git.lines(["tag"])).toEqual([]);

    NodeFS.writeFileSync(NodePath.join(fork.path, "stray.txt"), "x");
    expect(preflight(fork.path)).toMatchObject({ status: "stop" });
  });

  it("pushes a main that is only ahead of origin, then goes on", () => {
    const { root, fork, commit } = makeRepos();
    const landed = commit(fork, "fork.txt", "landed but never pushed");
    expect(preflight(fork.path)).toMatchObject({ status: "nothing-to-do", pushed: 1 });
    expect(gitIn(NodePath.join(root, "origin.git")).out(["rev-parse", "main"]).trim()).toBe(landed);
    expect(preflight(fork.path)).not.toHaveProperty("pushed");
  });

  it("names the fork's nightly built from main, and none once main moves past it", () => {
    const { root, fork, commit } = makeRepos();
    const origin = gitIn(NodePath.join(root, "origin.git"));
    expect(preflight(fork.path)).not.toHaveProperty("nightly");

    origin.out(["tag", "v0.1.14-nightly.20261201.807", "main"]);
    expect(preflight(fork.path)).toMatchObject({
      status: "nothing-to-do",
      nightly: "v0.1.14-nightly.20261201.807",
    });
    expect(fork.git.lines(["tag"])).toEqual([]);

    commit(fork, "fork.txt", "a local change after that nightly");
    expect(preflight(fork.path)).toMatchObject({ status: "nothing-to-do", pushed: 1 });
    expect(preflight(fork.path)).not.toHaveProperty("nightly");
  });

  it("stops every night main is behind origin, even with no new tag", () => {
    const { root, fork, commit } = makeRepos();
    const other = NodePath.join(root, "other");
    fork.git.out(["clone", "--quiet", NodePath.join(root, "origin.git"), other]);
    commit({ path: other, git: gitIn(other) }, "other.txt", "pushed from elsewhere");
    gitIn(other).out(["push", "--quiet", "origin", "main"]);
    commit(fork, "fork.txt", "landed but never pushed");
    expect(preflight(fork.path)).toMatchObject({
      status: "stop",
      reason: expect.stringContaining("differs from origin/main (1 unpushed, 1 unpulled"),
    });
  });

  it("stops when a branch for the same tag is left from an earlier night", () => {
    const { upstream, fork, commit } = makeRepos();
    commit(upstream, "up.txt", "second");
    upstream.git.out(["tag", "v0.1.0-nightly.20261128.2"]);
    fork.git.out(["branch", "upstream-nightly-20261128.2"]);
    expect(preflight(fork.path)).toMatchObject({
      status: "stop",
      reason: expect.stringContaining("already exists"),
    });
  });

  it("names a half-merged branch with its worktree, and a merged one whose cleanup did not finish", () => {
    const { root, upstream, fork, commit } = makeRepos();
    const second = commit(upstream, "up.txt", "second");
    fork.git.out(["fetch", "--quiet", "--no-tags", "upstream", second]);
    fork.git.out(["branch", "upstream-nightly-20261126.1"]);
    const worktree = NodePath.join(root, "half");
    fork.git.out(["worktree", "add", "--quiet", "-b", "upstream-nightly-20261127.1", worktree]);
    gitIn(worktree).out(["merge", "--quiet", "--no-ff", "--no-commit", second]);

    expect(preflight(fork.path).unfinishedBranches).toEqual([
      {
        branch: "upstream-nightly-20261126.1",
        state: ["already in main; last night's cleanup did not finish"],
      },
      {
        branch: "upstream-nightly-20261127.1",
        worktree: expect.stringMatching(/half$/),
        state: ["merge in progress in its worktree", "uncommitted changes in its worktree"],
      },
    ]);
  });
});

describe("catalogs in a throwaway repository", () => {
  const catalog = (keys: ReadonlyArray<string>) =>
    `{\n${keys.map((key) => `  "${key}": "${key.toUpperCase()}"`).join(",\n")}\n}\n`;
  const path = "apps/web/src/i18n/translations/en.json";

  function conflictedCatalog() {
    const { fork } = makeRepos();
    const write = (keys: ReadonlyArray<string>, message: string) => {
      NodeFS.mkdirSync(NodePath.join(fork.path, NodePath.dirname(path)), { recursive: true });
      NodeFS.writeFileSync(NodePath.join(fork.path, path), catalog(keys));
      fork.git.out(["add", path]);
      fork.git.out(["commit", "--quiet", "-m", message]);
    };
    write(["a", "b"], "base");
    fork.git.out(["switch", "--quiet", "-c", "up"]);
    write(["a", "upstream", "b"], "upstream adds a key");
    fork.git.out(["switch", "--quiet", "main"]);
    write(["a", "fork", "b"], "the fork adds a key");
    expect(fork.git.run(["merge", "--no-ff", "--no-commit", "up"]).status).not.toBe(0);
    return fork;
  }

  it("writes and stages nothing on a dry run", () => {
    const fork = conflictedCatalog();
    const before = NodeFS.readFileSync(NodePath.join(fork.path, path), "utf8");
    const result = catalogs(fork.path, { dryRun: true });
    expect(result.files).toContainEqual(expect.objectContaining({ path, status: "would write" }));
    expect(NodeFS.readFileSync(NodePath.join(fork.path, path), "utf8")).toBe(before);
    expect(fork.git.lines(["diff", "--name-only", "--diff-filter=U"])).toEqual([path]);
  });

  it("writes and stages a conflicted catalog with both sides' keys", () => {
    const fork = conflictedCatalog();
    const result = catalogs(fork.path, { dryRun: false });
    expect(result).toMatchObject({ ok: true });
    expect(result.files).toContainEqual(expect.objectContaining({ path, status: "written" }));
    expect(fork.git.lines(["diff", "--name-only", "--diff-filter=U"])).toEqual([]);
    const staged = JSON.parse(fork.git.out(["show", `:${path}`]));
    expect(Object.keys(staged).sort()).toEqual(["a", "b", "fork", "upstream"]);
  });
});

describe("land in throwaway repositories", () => {
  const tag = "v0.1.0-nightly.20261128.2";
  const branch = "upstream-nightly-20261128.2";

  function reviewedBranch() {
    const repos = makeRepos();
    const { upstream, fork, commit } = repos;
    const upstreamCommit = commit(upstream, "up.txt", "second");
    fork.git.out(["fetch", "--quiet", "--no-tags", "upstream", upstreamCommit]);
    fork.git.out(["switch", "--quiet", "-c", branch]);
    fork.git.out([
      "merge",
      "--quiet",
      "--no-ff",
      "-m",
      `Merge upstream\n\nUpstream-Nightly: ${tag}`,
      upstreamCommit,
    ]);
    fork.git.out(["switch", "--quiet", "main"]);
    const tip = fork.git.out(["rev-parse", branch]).trim();
    return { ...repos, reviewed: { branch, tip, commit: upstreamCommit, tag } };
  }

  it("lands the reviewed tip and prints the push for the caller", () => {
    const { fork, reviewed } = reviewedBranch();
    const result = land(fork.path, reviewed);
    expect(result).toMatchObject({ status: "landed", lockfileChanged: false, to: reviewed.tip });
    expect(result.next).toContain("git push origin main");
  });

  it("lists the build and the removeWorktrees script commands for the doer's worktree", () => {
    const { fork, reviewed } = reviewedBranch();
    const worktree = NodePath.join(NodePath.dirname(fork.path), "worktrees", "doer");
    fork.git.out(["worktree", "add", "--quiet", worktree, reviewed.branch]);
    const result = land(fork.path, reviewed);
    expect(result.status).toBe("landed");
    expect(result.next?.slice(-3)).toEqual([
      expect.stringMatching(
        /^node ".+\/worktrees\/doer\/scripts\/fork\/nightlyBuild\.ts" --repo ".+\/worktrees\/doer"$/,
      ),
      expect.stringMatching(
        /^node ".+\/fork\/scripts\/fork\/removeWorktrees\.ts" --repo ".+\/fork" --worktrees ".+\/worktrees" --path ".+\/worktrees\/doer" --yes --force$/,
      ),
      `git branch -d ${reviewed.branch}`,
    ]);
  });

  const refusals: ReadonlyArray<
    [string, (setup: ReturnType<typeof reviewedBranch>) => Parameters<typeof land>[1], string]
  > = [
    [
      "the checkout is dirty",
      ({ fork, reviewed }) => {
        NodeFS.writeFileSync(NodePath.join(fork.path, "stray.txt"), "x");
        return reviewed;
      },
      "uncommitted",
    ],
    [
      "the checkout is not on main",
      ({ fork, reviewed }) => {
        fork.git.out(["switch", "--quiet", "--detach", "main"]);
        return reviewed;
      },
      "not main",
    ],
    [
      "main differs from origin",
      ({ fork, commit, reviewed }) => {
        commit(fork, "fork.txt", "unpushed");
        return reviewed;
      },
      "differs from origin/main",
    ],
    [
      "the branch does not descend from main",
      ({ fork, commit, reviewed }) => {
        commit(fork, "fork.txt", "on main");
        fork.git.out(["push", "--quiet", "origin", "main"]);
        return reviewed;
      },
      "does not descend from main",
    ],
    [
      "the branch moved after review",
      ({ fork, commit, reviewed }) => {
        fork.git.out(["switch", "--quiet", branch]);
        commit(fork, "fork.txt", "after the PASS");
        fork.git.out(["switch", "--quiet", "main"]);
        return reviewed;
      },
      "changed after review",
    ],
    [
      "the tip is not a full sha",
      ({ reviewed }) => ({ ...reviewed, tip: reviewed.tip.slice(0, 12) }),
      "must be the full sha from PASS",
    ],
    [
      "the branch lacks the upstream commit",
      ({ fork, commit, reviewed }) => {
        const elsewhere = commit(fork, "other.txt", "not on the branch");
        fork.git.out(["reset", "--quiet", "--hard", "HEAD~1"]);
        return { ...reviewed, commit: elsewhere };
      },
      "does not contain upstream's",
    ],
    [
      "the trailer names another tag",
      ({ reviewed }) => ({ ...reviewed, tag: "v0.1.0-nightly.20261129.1" }),
      "Upstream-Nightly: v0.1.0-nightly.20261129.1",
    ],
  ];

  it.each(refusals)("refuses when %s", (_name, arrange, reason) => {
    const setup = reviewedBranch();
    const reviewed = arrange(setup);
    const mainBefore = setup.fork.git.out(["rev-parse", "main"]);
    expect(land(setup.fork.path, reviewed)).toMatchObject({
      status: "stop",
      reason: expect.stringContaining(reason),
    });
    expect(setup.fork.git.out(["rev-parse", "main"])).toBe(mainBefore);
  });
});
