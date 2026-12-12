#!/usr/bin/env node
// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A one-shot asset export; plain Node keeps it small.

// Renders t13z Code's icons from assets/fork/icon.svg: `node scripts/fork/exportIcons.ts`.

import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";
import sharp from "sharp";

import { encodePngIco } from "../lib/icon-export.ts";
import { FORK_BRAND_ASSET_PATHS } from "./brandAssets.ts";

/** The source is a 1024px macOS icon whose body sits 100px inside each edge (Apple's safe area). */
const MAC_ICON_SIZE = 1024;
const ICON_BODY = { left: 100, top: 100, width: 824, height: 824 };
const FAVICON_ICO_SIZES = [16, 32, 48] as const;

export const FORK_WEB_ICON_SIZES = {
  webFavicon16Png: 16,
  webFavicon32Png: 32,
  webAppleTouchIconPng: 180,
  webIcon192Png: 192,
  webIcon512Png: 512,
} as const satisfies Partial<Record<keyof typeof FORK_BRAND_ASSET_PATHS, number>>;

// Web icons are cropped to the body, where the macOS drop shadow would only smudge the corners.
const withoutShadow = (svg: string) => svg.replace(/<[a-z]+ id="shadow"[^>]*\/>/, "");

const renderWebIcon = (body: Buffer, size: number) =>
  sharp(body).resize(size, size).png().toBuffer();

export async function renderForkIcons(
  svg: string,
): Promise<ReadonlyArray<{ readonly path: string; readonly contents: Buffer }>> {
  const macIcon = await sharp(Buffer.from(svg))
    .resize(MAC_ICON_SIZE, MAC_ICON_SIZE)
    .png()
    .toBuffer();
  const body = await sharp(Buffer.from(withoutShadow(svg)))
    .resize(MAC_ICON_SIZE, MAC_ICON_SIZE)
    .extract(ICON_BODY)
    .png()
    .toBuffer();
  const webIcons = await Promise.all(
    Object.entries(FORK_WEB_ICON_SIZES).map(async ([key, size]) => ({
      path: FORK_BRAND_ASSET_PATHS[key as keyof typeof FORK_WEB_ICON_SIZES],
      contents: await renderWebIcon(body, size),
    })),
  );
  const favicon = encodePngIco(
    await Promise.all(
      FAVICON_ICO_SIZES.map(async (size) => ({
        size,
        contents: await renderWebIcon(body, size),
      })),
    ),
  );
  return [
    { path: FORK_BRAND_ASSET_PATHS.macIconPng, contents: macIcon },
    ...webIcons,
    { path: FORK_BRAND_ASSET_PATHS.webFaviconIco, contents: favicon },
  ];
}

if (import.meta.main) {
  const repoRoot = NodeURL.fileURLToPath(new URL("../..", import.meta.url));
  const svg = await NodeFSP.readFile(
    NodePath.join(repoRoot, FORK_BRAND_ASSET_PATHS.iconSvg),
    "utf8",
  );
  for (const output of await renderForkIcons(svg)) {
    await NodeFSP.writeFile(NodePath.join(repoRoot, output.path), output.contents);
    console.log(`wrote ${output.path}`);
  }
}
