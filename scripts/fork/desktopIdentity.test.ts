// oxlint-disable effecttsgo/node-builtin-import -- Reads committed asset files; plain Node keeps it small.
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { forkIdentity } from "@t3tools/shared/fork/identity";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";

import { applyWebBrandAssets } from "../apply-web-brand-assets.ts";
import {
  createBuildConfig,
  resolveDesktopBuildIconAssets,
  resolveDesktopWebAssetBrand,
} from "../build-desktop-artifact.ts";
import { readPngDimensions } from "../lib/icon-export.ts";
import { FORK_BRAND_ASSET_PATHS } from "./brandAssets.ts";
import { FORK_WEB_ICON_SIZES } from "./exportIcons.ts";

const VERSIONS = ["0.0.33", "0.0.43-nightly.20260929.2428"];
const repoRoot = NodeURL.fileURLToPath(new URL("../..", import.meta.url));

it.layer(NodeServices.layer)("fork desktop identity", (it) => {
  it.effect.each(VERSIONS)(
    "packages %s as one t13z Code app with its own bundle id and link schemes",
    (version) =>
      Effect.gen(function* () {
        const config = yield* createBuildConfig(
          "mac",
          "dmg",
          version,
          false,
          false,
          undefined,
          undefined,
        );

        assert.equal(config.appId, forkIdentity.bundleId);
        assert.equal(config.productName, forkIdentity.appName);
        const schemes = (
          config.mac as { protocols: ReadonlyArray<{ schemes: ReadonlyArray<string> }> }
        ).protocols.flatMap((protocol) => protocol.schemes);
        assert.includeMembers(schemes, [forkIdentity.linkScheme, forkIdentity.devLinkScheme]);
        assert.notInclude(schemes, "t3code");
        assert.notInclude(schemes, "t3code-dev");
      }),
  );

  it.effect.each(VERSIONS)("names %s's build files t13z-Code-<version>-<arch>", (version) =>
    Effect.gen(function* () {
      const config = yield* createBuildConfig(
        "mac",
        "dmg",
        version,
        false,
        false,
        undefined,
        undefined,
      );

      // electron-builder fills in the ${...} macros, so the update manifest names the same files.
      assert.equal(config.artifactName, "t13z-Code-${version}-${arch}.${ext}");
    }),
  );

  it.effect.each(VERSIONS)("brands %s's app and web client with the fork's icons", (version) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      assert.equal(
        resolveDesktopBuildIconAssets(version).macIconPng,
        FORK_BRAND_ASSET_PATHS.macIconPng,
      );
      const config = yield* createBuildConfig(
        "mac",
        "dmg",
        version,
        false,
        false,
        undefined,
        undefined,
      );
      const mac = config.mac as {
        extraResources?: ReadonlyArray<{ from: string; to: string }>;
        extendInfo?: { CFBundleIconName?: string };
      };
      assert.deepEqual(mac.extraResources, [
        {
          from: NodePath.join(repoRoot, FORK_BRAND_ASSET_PATHS.macIconAssetCatalog),
          to: "Assets.car",
        },
      ]);
      assert.equal(mac.extendInfo?.CFBundleIconName, "app-icon");

      const target = yield* fs.makeTempDirectoryScoped({ prefix: "fork-web-icons-" });
      yield* applyWebBrandAssets(resolveDesktopWebAssetBrand(version), target);
      for (const [served, source] of [
        ["favicon.ico", FORK_BRAND_ASSET_PATHS.webFaviconIco],
        ["favicon-16x16.png", FORK_BRAND_ASSET_PATHS.webFavicon16Png],
        ["favicon-32x32.png", FORK_BRAND_ASSET_PATHS.webFavicon32Png],
        ["apple-touch-icon.png", FORK_BRAND_ASSET_PATHS.webAppleTouchIconPng],
        ["icon-192x192.png", FORK_BRAND_ASSET_PATHS.webIcon192Png],
        ["icon-512x512.png", FORK_BRAND_ASSET_PATHS.webIcon512Png],
      ] as const) {
        assert.deepEqual(
          yield* fs.readFile(`${target}/${served}`),
          yield* fs.readFile(NodePath.join(repoRoot, source)),
          served,
        );
      }
    }),
  );
});

it("commits every fork icon at its size", async () => {
  const mac = await NodeFSP.readFile(NodePath.join(repoRoot, FORK_BRAND_ASSET_PATHS.macIconPng));
  assert.deepEqual(readPngDimensions(mac), { width: 1024, height: 1024 });
  for (const [key, size] of Object.entries(FORK_WEB_ICON_SIZES)) {
    const png = await NodeFSP.readFile(
      NodePath.join(repoRoot, FORK_BRAND_ASSET_PATHS[key as keyof typeof FORK_WEB_ICON_SIZES]),
    );
    assert.deepEqual(readPngDimensions(png), { width: size, height: size }, key);
  }
  for (const path of [
    FORK_BRAND_ASSET_PATHS.iconSvg,
    FORK_BRAND_ASSET_PATHS.dmgBackgroundSvg,
    FORK_BRAND_ASSET_PATHS.macIconAssetCatalog,
    FORK_BRAND_ASSET_PATHS.webFaviconIco,
  ]) {
    assert.isTrue((await NodeFSP.stat(NodePath.join(repoRoot, path))).size > 0, path);
  }
});
