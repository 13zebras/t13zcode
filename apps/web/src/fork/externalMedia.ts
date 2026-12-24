import { DEFAULT_UNIFIED_SETTINGS, type UnifiedSettings } from "@t3tools/contracts/settings";
import type { MarkdownImageSource } from "@t3tools/shared/markdownLinks";
import { msg } from "gt-react";

import { resolveProtocolRelativeMediaUrl } from "../components/media/mediaContent";
import type { MessageResolver } from "../i18n/messages";
import type { SettingsSearchItem } from "../components/settings/settingsSearch";

/**
 * Whether rendering this Markdown media source would contact another host. `data:` and `blob:`
 * sources are already in the page, and host files load through the environment's own asset route.
 */
export function isExternalMediaSource(
  source: MarkdownImageSource,
): source is Extract<MarkdownImageSource, { _tag: "Direct" }> {
  return source._tag === "Direct" && !/^(?:data|blob):/i.test(source.uri);
}

/**
 * The host a click would contact, resolved as the renderer's `src` is against the page's `base`:
 * `https:evil.com` is another host only when the page is not itself on `https:`.
 */
export function externalMediaHost(uri: string, base: string): string {
  try {
    return new URL(resolveProtocolRelativeMediaUrl(uri), base).host || uri;
  } catch {
    return uri;
  }
}

const EXTERNAL_MEDIA_TITLE = msg("Load external media automatically");

export const EXTERNAL_MEDIA_SETTINGS_SEARCH_ITEM = {
  id: "external-media",
  title: EXTERNAL_MEDIA_TITLE,
  to: "/settings/chat",
  searchTerms: [
    msg("remote images pictures video audio privacy tracking pixel ip address click to load"),
  ],
} as const satisfies SettingsSearchItem;

export function changedExternalMediaSettingLabels(
  settings: Pick<UnifiedSettings, "loadExternalMediaAutomatically">,
  resolve: MessageResolver,
): string[] {
  return settings.loadExternalMediaAutomatically ===
    DEFAULT_UNIFIED_SETTINGS.loadExternalMediaAutomatically
    ? []
    : [resolve(EXTERNAL_MEDIA_TITLE)];
}

export const EXTERNAL_MEDIA_DEFAULT_SETTINGS = {
  loadExternalMediaAutomatically: DEFAULT_UNIFIED_SETTINGS.loadExternalMediaAutomatically,
};
