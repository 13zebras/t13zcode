import * as NodeModule from "node:module";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { forkIdentity } from "@t3tools/shared/fork/identity";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { createBuildConfig, resolveDesktopUpdateChannel } from "../build-desktop-artifact.ts";

const require = NodeModule.createRequire(import.meta.url);
const { prereleaseVersion } = require("../../.github/scripts/release-version.cjs") as {
  prereleaseVersion: (input: {
    readonly channel: "nightly" | "preview";
    readonly desktopVersion: string;
    readonly date: string;
    readonly runNumber: number;
    readonly sha: string;
  }) => { readonly version: string; readonly tag: string };
};

// nightlyBuild.ts and .github/workflows/fork-nightly.yml version their builds with upstream's release-version.cjs.
const NIGHTLY_VERSION = /^\d+\.\d+\.\d+-nightly\.\d{8}\.\d+$/;

const macPublish = (version: string, env: Record<string, string>) =>
  createBuildConfig("mac", "dmg", version, true, false, undefined, undefined).pipe(
    Effect.map((config) => config.publish),
    Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env }))),
  );

it.layer(NodeServices.layer)("fork nightly release", (it) => {
  it.effect(
    "versions a nightly as the next patch, dated and numbered, on the nightly channel",
    () =>
      Effect.sync(() => {
        const metadata = prereleaseVersion({
          channel: "nightly",
          desktopVersion: "0.1.13",
          date: "2026-11-27T00:00:00.000Z",
          runNumber: 42,
          sha: "abc1234def5678",
        });

        assert.equal(metadata.version, "0.1.14-nightly.20261127.42");
        assert.equal(metadata.tag, "v0.1.14-nightly.20261127.42");
        assert.match(metadata.version, NIGHTLY_VERSION);
        assert.equal(resolveDesktopUpdateChannel(metadata.version), "nightly");
      }),
  );

  it.effect("reads its base version from apps/desktop/package.json", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* path.fromFileUrl(new URL("../..", import.meta.url));
      const pkg = JSON.parse(
        yield* fs.readFileString(path.join(root, "apps/desktop/package.json")),
      ) as { readonly version: string };
      const version = prereleaseVersion({
        channel: "nightly",
        desktopVersion: pkg.version,
        date: "2026-11-27T00:00:00.000Z",
        runNumber: 1,
        sha: "abc1234",
      }).version;

      assert.match(version, NIGHTLY_VERSION);
    }),
  );

  it.effect("points a build made in the fork's workflow at the fork's releases", () =>
    Effect.gen(function* () {
      const publish = yield* macPublish("0.1.14-nightly.20261127.42", {
        GITHUB_REPOSITORY: forkIdentity.updateRepository,
      });
      const [owner, repo] = forkIdentity.updateRepository.split("/");

      assert.deepStrictEqual(publish, [
        { provider: "github", owner, repo, releaseType: "prerelease", channel: "nightly" },
      ]);
    }),
  );

  it.effect("gives a local build no update feed rather than upstream's", () =>
    Effect.gen(function* () {
      assert.isNull(yield* macPublish("0.1.14-nightly.20261127.42", {}));
      assert.isNull(yield* macPublish("0.1.14", {}));
    }),
  );
});
