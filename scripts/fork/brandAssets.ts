import {
  resolveWebIconOverrides,
  type IconOverride,
  type WebAssetBrand,
} from "../lib/brand-assets.ts";

/**
 * t13z Code's icon files. `exportIcons.ts` renders every PNG and ICO here from `iconSvg`, so
 * final artwork replaces that one file. The build converts `dmgBackgroundSvg` itself.
 */
export const FORK_BRAND_ASSET_PATHS = {
  iconSvg: "assets/fork/icon.svg",
  iconComposerProject: "assets/fork/app-icon.icon",
  dmgBackgroundSvg: "assets/fork/dmg-background.svg",
  macIconPng: "assets/fork/t13z-macos-1024.png",
  macIconAssetCatalog: "assets/fork/Assets.car",
  webFaviconIco: "assets/fork/t13z-web-favicon.ico",
  webFavicon16Png: "assets/fork/t13z-web-favicon-16x16.png",
  webFavicon32Png: "assets/fork/t13z-web-favicon-32x32.png",
  webAppleTouchIconPng: "assets/fork/t13z-web-apple-touch-180.png",
  webIcon192Png: "assets/fork/t13z-web-icon-192x192.png",
  webIcon512Png: "assets/fork/t13z-web-icon-512x512.png",
} as const;

/** The web client's icon files by the name they are served under. */
const FORK_WEB_ICONS_BY_FILE_NAME: Readonly<Record<string, string>> = {
  "favicon.ico": FORK_BRAND_ASSET_PATHS.webFaviconIco,
  "favicon-16x16.png": FORK_BRAND_ASSET_PATHS.webFavicon16Png,
  "favicon-32x32.png": FORK_BRAND_ASSET_PATHS.webFavicon32Png,
  "apple-touch-icon.png": FORK_BRAND_ASSET_PATHS.webAppleTouchIconPng,
  "icon-192x192.png": FORK_BRAND_ASSET_PATHS.webIcon192Png,
  "icon-512x512.png": FORK_BRAND_ASSET_PATHS.webIcon512Png,
};

/**
 * Upstream's web icon copies with the fork's icons as sources. Development builds keep
 * upstream's icons, which `vp run icons:check` compares against `apps/web/public`.
 */
export function resolveForkWebIconOverrides(
  brand: WebAssetBrand,
  targetDirectory: string,
): ReadonlyArray<IconOverride> {
  const overrides = resolveWebIconOverrides(brand, targetDirectory);
  if (brand === "development") return overrides;
  return overrides.map((override) => ({
    ...override,
    sourceRelativePath:
      FORK_WEB_ICONS_BY_FILE_NAME[override.targetRelativePath.split("/").at(-1) ?? ""] ??
      override.sourceRelativePath,
  }));
}
