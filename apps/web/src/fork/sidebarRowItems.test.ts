import { DEFAULT_SIDEBAR_ROW_LAYOUT } from "@t3tools/client-runtime/thread-row-layout";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import { expect, it } from "vite-plus/test";

import { forkRowLayout } from "./sidebarRowItems";

const ids = (layout: typeof DEFAULT_SIDEBAR_ROW_LAYOUT) =>
  [layout.top, layout.middle, layout.bottom, layout.hidden].flat().map((token) => token.id);

it("drops the linked issues item while the issues switch is off, and keeps the others", () => {
  const before = ids(DEFAULT_SIDEBAR_ROW_LAYOUT);
  expect(before).toContain("issues");
  const after = ids(forkRowLayout(DEFAULT_SIDEBAR_ROW_LAYOUT));
  expect(after.includes("issues")).toBe(forkPolicy.issues);
  expect(after.filter((id) => id !== "issues")).toEqual(before.filter((id) => id !== "issues"));
});
