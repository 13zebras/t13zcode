import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { IssueTrackerKind, type ThreadIssueLink } from "@t3tools/contracts/issue";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import { expect, it, vi } from "vite-plus/test";

import "~/index.css";

import { ThreadDetailsThreadIssueRows } from "../components/chat/ThreadDetailsIssueRows";
import { render } from "../../test/render";

const title = "Linked from the thread";

vi.mock("~/state/entities", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/state/entities")>()),
  useThreadIssueLinks: () => [
    {
      tracker: IssueTrackerKind.make("github"),
      host: "github.com",
      scope: "owner/repo",
      key: "7",
      projectId: ProjectId.make("project"),
      url: "https://github.com/owner/repo/issues/7",
      source: "manual",
      linkedAt: "2026-12-01T00:00:00.000Z",
      displayKey: "#7",
      title,
    } as ThreadIssueLink,
  ],
}));

it("lists the thread's linked issues only while issues are on", async () => {
  await using screen = await render(
    <ThreadDetailsThreadIssueRows
      threadRef={{
        environmentId: EnvironmentId.make("environment"),
        threadId: ThreadId.make("thread"),
      }}
    />,
  );
  expect(screen.getByText(title, { exact: true }).elements().length).toBe(
    forkPolicy.issues ? 1 : 0,
  );
});
