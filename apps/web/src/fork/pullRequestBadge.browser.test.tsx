import { resolveThreadPullRequestBadge } from "@t3tools/client-runtime/thread-pull-requests";
import { EnvironmentId, type ThreadPullRequestLink } from "@t3tools/contracts";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../test/render";
import { InlineButton } from "../components/ui/button";
import {
  ThreadPullRequestBadgeControl,
  ThreadRowLeadingStatus,
} from "../components/ThreadStatusIndicators";
import { AppAtomRegistryProvider } from "../rpc/atomRegistry";
import { makeThreadFixture } from "../test-fixtures";

const environmentId = EnvironmentId.make("environment-test");

vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProject: () => null,
  useServerConfigs: (() =>
    new Map([
      [environmentId, { environment: { capabilities: { threadPullRequests: true } } }],
    ])) as never,
}));

const link = (number: number): ThreadPullRequestLink => ({
  host: "github.com",
  repository: "example/repo",
  number,
  url: `https://github.com/example/repo/pull/${number}`,
  source: "manual",
  linkedAt: "2026-01-01T00:00:00Z",
  stack: null,
  snapshot: {
    state: "open",
    title: `Change ${number}`,
    headBranch: `branch-${number}`,
    baseBranch: "main",
    isDraft: false,
    updatedAt: null,
    syncedAt: "2026-01-03T00:00:00Z",
  },
});

it("shows a thread's pull request status on its row while the pull request pages are off", async () => {
  await using screen = await render(
    <AppAtomRegistryProvider>
      <ThreadRowLeadingStatus
        thread={makeThreadFixture({
          environmentId,
          linkedPullRequest: null,
          branchPullRequest: null,
          pullRequests: [link(7)],
        })}
      />
    </AppAtomRegistryProvider>,
  );
  await expect.element(screen.getByLabelText("PR #7 - Open: Change 7")).toBeVisible();
});

it("opens the pull request itself, not the linked items panel, while the pages are off", async () => {
  const pullRequests = [link(7), link(8)];
  const onOpenList = vi.fn();
  const onOpenPullRequest = vi.fn((event: { preventDefault: () => void }) =>
    event.preventDefault(),
  );
  await using screen = await render(
    <AppAtomRegistryProvider>
      <ThreadPullRequestBadgeControl
        render={<InlineButton />}
        badge={resolveThreadPullRequestBadge(pullRequests)}
        environmentId={environmentId}
        projectId={null}
        pullRequests={pullRequests}
        number={7}
        url={pullRequests[0]!.url}
        status={null}
        onOpenList={onOpenList}
        onOpenPullRequest={onOpenPullRequest}
      />
    </AppAtomRegistryProvider>,
  );
  const badge = screen.getByRole(forkPolicy.pullRequestPages ? "button" : "link").first();
  await badge.click();
  expect(onOpenList).toHaveBeenCalledTimes(forkPolicy.pullRequestPages ? 1 : 0);
  expect(onOpenPullRequest).toHaveBeenCalledTimes(forkPolicy.pullRequestPages ? 0 : 1);
});
