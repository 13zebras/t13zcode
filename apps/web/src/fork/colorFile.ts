import { createEnvironmentRpcSubscriptionAtomFamily } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { FORK_COLOR_FILE_WS_METHOD } from "@t3tools/contracts/rpc";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { connectionAtomRuntime } from "../connection/runtime";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { primaryEnvironmentIdAtom } from "../state/primaryEnvironment";
import { stripFetches, withoutFetchingShorthands } from "../themeCss";
import { forkColorSheet } from "./colorFileSheet";

/** The last content received, applied before the first paint so colours do not flash. */
export const COLOR_FILE_CACHE_KEY = "t13z:color-file-css";

const colorFileAtom = createEnvironmentRpcSubscriptionAtomFamily(connectionAtomRuntime, {
  label: "fork:color-file",
  tag: FORK_COLOR_FILE_WS_METHOD,
});

let appliedCss = "";

/**
 * Applies the colour file's content in its own sheet, after the theme's, with the same fetch
 * stripping as theme CSS. One sheet text swap; an empty string clears it.
 */
export function applyForkColorCss(css: string): void {
  if (typeof document === "undefined" || typeof CSSStyleSheet === "undefined") return;
  if (css === appliedCss) return;
  const sheet = forkColorSheet();
  try {
    sheet.replaceSync(withoutFetchingShorthands(css));
    stripFetches(sheet);
    appliedCss = css;
  } catch {
    // A half-cleaned sheet can still fetch; leave none applied.
    sheet.replaceSync("");
    appliedCss = "";
  }
}

/** Applies the content last received, before the server answers. */
export function applyCachedForkColorCss(): void {
  let cached = "";
  try {
    cached = localStorage.getItem(COLOR_FILE_CACHE_KEY) ?? "";
  } catch {
    // No storage: the defaults show until the server answers.
  }
  applyForkColorCss(cached);
}

/** Applies content from the server and caches it for the next start. */
export function receiveForkColorCss(css: string): void {
  applyForkColorCss(css);
  try {
    if (css === "") localStorage.removeItem(COLOR_FILE_CACHE_KEY);
    else localStorage.setItem(COLOR_FILE_CACHE_KEY, css);
  } catch {
    // Without storage the colours still apply; only the next start shows defaults first.
  }
}

/**
 * Applies the cached colour file, then follows the primary environment's (fork/FORK.md, "Stream
 * colours"). Off by `forkPolicy.colorFile`, it does nothing.
 */
export function startForkColorFile(): void {
  if (!forkPolicy.colorFile) return;
  applyCachedForkColorCss();
  let followed: EnvironmentId | null = null;
  let unfollow = () => {};
  appAtomRegistry.subscribe(
    primaryEnvironmentIdAtom,
    (environmentId) => {
      if (environmentId === followed) return;
      followed = environmentId;
      unfollow();
      unfollow =
        environmentId === null
          ? () => {}
          : appAtomRegistry.subscribe(
              colorFileAtom({ environmentId, input: {} }),
              (result) => {
                if (AsyncResult.isSuccess(result)) receiveForkColorCss(result.value.css);
                // Only a server without the stream fails it: dropped connections are retried.
                else if (AsyncResult.isFailure(result)) receiveForkColorCss("");
              },
              { immediate: true },
            );
    },
    { immediate: true },
  );
}
