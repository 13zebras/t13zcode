// @effect-diagnostics nodeBuiltinImport:off - Builds throwaway git repositories; plain Node matches the script under test.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { describe, expect, it, onTestFinished } from "@effect/vitest";

import {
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
  const previous = process.env.GIT_CONFIG_GLOBAL;
  const globalConfig = NodePath.join(root, "gitconfig");
  NodeFS.writeFileSync(
    globalConfig,
    "[user]\n\tname = Test\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n",
  );
  process.env.GIT_CONFIG_GLOBAL = globalConfig;
  onTestFinished(() => {
    if (previous === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = previous;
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
  return { upstream, fork, commit };
}

describe("preflight and land in throwaway repositories", () => {
  it("goes when upstream has a newer nightly, and has nothing to do once main holds it", () => {
    const { upstream, fork, commit } = makeRepos();
    expect(preflight(fork.path)).toMatchObject({ status: "nothing-to-do" });

    const second = commit(upstream, "up.txt", "second");
    upstream.git.out(["tag", "-a", "-m", "annotated", "v0.1.0-nightly.20261128.2"]);
    expect(preflight(fork.path)).toMatchObject({
      status: "go",
      tag: "v0.1.0-nightly.20261128.2",
      commit: second,
      behind: 1,
      branch: "upstream-nightly-20261128.2",
    });
    expect(fork.git.lines(["tag"])).toEqual([]);

    NodeFS.writeFileSync(NodePath.join(fork.path, "stray.txt"), "x");
    expect(preflight(fork.path)).toMatchObject({ status: "stop" });
  });

  it("lands only a branch that carries the trailer, and prints the push for the caller", () => {
    const { fork, commit } = makeRepos();
    fork.git.out(["switch", "--quiet", "-c", "upstream-nightly-20261128.2"]);
    commit(fork, "fork.txt", "no trailer");
    fork.git.out(["switch", "--quiet", "main"]);
    expect(land(fork.path, "upstream-nightly-20261128.2")).toMatchObject({ status: "stop" });

    fork.git.out(["switch", "--quiet", "upstream-nightly-20261128.2"]);
    NodeFS.writeFileSync(NodePath.join(fork.path, "fork.txt"), "merged\n");
    fork.git.out([
      "commit",
      "--quiet",
      "-am",
      "merge\n\nUpstream-Nightly: v0.1.0-nightly.20261128.2",
    ]);
    fork.git.out(["switch", "--quiet", "main"]);
    const result = land(fork.path, "upstream-nightly-20261128.2");
    expect(result).toMatchObject({ status: "landed", lockfileChanged: false });
    expect(result.next).toContain("git push origin main");
    expect(fork.git.out(["rev-parse", "main"])).toBe(
      fork.git.out(["rev-parse", "upstream-nightly-20261128.2"]),
    );
  });
});
