import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { forkIdentity } from "@t3tools/shared/fork/identity";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";

import { createBuildConfig, resolveDesktopUpdateChannel } from "../build-desktop-artifact.ts";
import {
  readDesktopBaseVersion,
  resolveNightlyReleaseMetadata,
  resolveNightlyTargetVersion,
} from "../resolve-nightly-release.ts";

// nightlyBuild.ts and .github/workflows/fork-nightly.yml version their builds with upstream's resolve-nightly-release.ts.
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
      Effect.gen(function* () {
        const baseVersion = yield* resolveNightlyTargetVersion("0.1.13");
        const metadata = resolveNightlyReleaseMetadata(
          baseVersion,
          "20261127",
          42,
          "abc1234def5678",
        );

        assert.equal(metadata.version, "0.1.14-nightly.20261127.42");
        assert.equal(metadata.tag, "v0.1.14-nightly.20261127.42");
        assert.equal(metadata.shortSha, "abc1234def56");
        assert.match(metadata.version, NIGHTLY_VERSION);
        assert.equal(resolveDesktopUpdateChannel(metadata.version), "nightly");
      }),
  );

  it.effect("reads its base version from apps/desktop/package.json", () =>
    Effect.gen(function* () {
      const baseVersion = yield* readDesktopBaseVersion(undefined);
      const version = resolveNightlyReleaseMetadata(baseVersion, "20261127", 1, "abc1234").version;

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
