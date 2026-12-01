import { EnvironmentId, ProjectId, type ProjectIconOverride } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { createMemoryHistory } from "@tanstack/react-router";
import type * as Context from "effect/Context";
import { describe, expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import { SidebarProjectFolderHeader } from "~/components/sidebar/SidebarProjectFolderHeader";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";
import { ProjectFolderName } from "./ProjectFolderName";

// The socket is the only fake layer.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

describe("project-organised sidebar", () => {
  it("draws upstream's row layout and none of the fork's second line", async () => {
    await page.viewport(1400, 900);
    const thread = threadWithHistory("details", 1);
    using _environment = installFakeEnvironment([thread]);
    // The defaults themselves: no sidebar or row settings are set here.
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    const router = getRouter(
      createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`] }),
    );
    await router.load();
    await using _app = await render(<AppRoot router={router} />, {
      // AppRoot brings its own router.
      router: false,
    });

    // `forkPolicy.threadRowDetails` is off: upstream's layout draws the row.
    const row = page.getByTestId("sidebar-row-folder").filter({ hasText: thread.title });
    await expect.element(row).toBeVisible();
    expect(row.element().querySelector('[data-testid="thread-row-details"]')).toBeNull();
  });

  it("colours a folder name like a monogram icon and keeps it neutral for an emoji", async () => {
    const group = (title: string, projectIcon: ProjectIconOverride): SidebarProjectSnapshot => ({
      id: ProjectId.make(title),
      environmentId: EnvironmentId.make("local"),
      title,
      workspaceRoot: `/projects/${title}`,
      repositoryIdentity: null,
      defaultModelSelection: null,
      scripts: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      projectIcon,
      projectKey: title,
      displayName: title,
      groupedProjectCount: 1,
      environmentPresence: "local-only",
      allRemoteMembersAreDesktopLocal: false,
      allRemoteMembersAreWsl: false,
      memberProjects: [],
      memberProjectRefs: [],
      remoteEnvironmentLabels: [],
      pinned: false,
      archived: false,
    });
    const header = (snapshot: SidebarProjectSnapshot) => (
      <SidebarProjectFolderHeader
        group={snapshot}
        collapsed={false}
        hiddenThreads={[]}
        onToggle={() => {}}
        onNewThread={() => {}}
        onContextMenu={() => {}}
      />
    );
    await using screen = await render(
      <ul>
        {header(group("lettered", { kind: "monogram", text: "LT", color: "violet" }))}
        {header(group("smiley", { kind: "emoji", emoji: "🙂" }))}
      </ul>,
    );

    const name = (title: string) =>
      screen.getByTestId("sidebar-project-folder-name").filter({ hasText: title });
    await expect.element(name("lettered")).toHaveAttribute("data-name-color", "violet");
    await expect.element(name("smiley")).toHaveAttribute("data-name-color", "neutral");
  });

  it("colours a folder name like a member's icon when the folder shows that icon", async () => {
    const lettered = {
      environmentId: EnvironmentId.make("remote"),
      title: "member",
      workspaceRoot: "/projects/member",
      projectIcon: { kind: "monogram", text: "MB", color: "teal" },
    } as const;
    await using screen = await render(
      <ProjectFolderName
        project={{
          environmentId: EnvironmentId.make("local"),
          title: "plain",
          workspaceRoot: "/projects/plain",
        }}
        name="plain"
        fallbackProjects={[lettered]}
      />,
    );

    await expect
      .element(screen.getByTestId("sidebar-project-folder-name"))
      .toHaveAttribute("data-name-color", "teal");
  });
});
