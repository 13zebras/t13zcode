import type { SidebarRowItemId, SidebarRowLayout } from "@t3tools/client-runtime/thread-row-layout";
import { forkPolicy } from "@t3tools/shared/fork/policy";

/** Sidebar row items of features a switch turns off, which no row draws and the editor omits. */
const HIDDEN_ROW_ITEMS: ReadonlyArray<readonly [boolean, ReadonlyArray<SidebarRowItemId>]> = [
  [forkPolicy.issues, ["issues"]],
];

const hiddenRowItems = new Set<SidebarRowItemId>(
  HIDDEN_ROW_ITEMS.flatMap(([enabled, ids]) => (enabled ? [] : ids)),
);

export function forkRowLayout(layout: SidebarRowLayout): SidebarRowLayout {
  if (hiddenRowItems.size === 0) return layout;
  const without = (tokens: SidebarRowLayout["top"]) =>
    tokens.filter((token) => !hiddenRowItems.has(token.id));
  return {
    ...layout,
    top: without(layout.top),
    middle: without(layout.middle),
    bottom: without(layout.bottom),
    hidden: without(layout.hidden),
  };
}
