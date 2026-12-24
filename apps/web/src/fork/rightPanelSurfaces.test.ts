import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import { expect, it } from "vite-plus/test";

import { selectThreadRightPanelState, useRightPanelStore } from "../rightPanelStore";

const ref = scopeThreadRef("env-1" as EnvironmentId, ThreadId.make("thread-fork"));

it("opens no issue or pull request tab while its feature is off, and other tabs as before", () => {
  const store = useRightPanelStore.getState();
  store.openPullRequest(ref, { projectId: "project-a", repository: "example/repo", number: 7 });
  store.openIssue(ref, {
    projectId: "project-a",
    tracker: "github",
    scope: "example/repo",
    key: "3",
  });
  store.openFile(ref, "src/app.ts");
  const kinds = selectThreadRightPanelState(
    useRightPanelStore.getState().byThreadKey,
    ref,
  ).surfaces.map((surface) => surface.kind);
  expect(kinds.includes("pull-request")).toBe(forkPolicy.pullRequestPages);
  expect(kinds.includes("issue")).toBe(forkPolicy.issues);
  expect(kinds).toContain("file");
});
