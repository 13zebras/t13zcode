import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ProjectIconOverride } from "@t3tools/contracts/project";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { createMemoryHistory } from "@tanstack/react-router";
import type * as Context from "effect/Context";
import type { CSSProperties } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/index.css";
// The thread route loads ChatView lazily; its first transform would eat the test's timeout.
import "~/components/ChatView";
import { applyAppearanceContrast } from "~/appearanceContrast";
import { ProjectMonogram } from "~/components/ProjectMonogram";
import { SidebarProjectFolderHeader } from "~/components/sidebar/SidebarProjectFolderHeader";
import { resolveSidebarRowLayout } from "~/components/sidebar/sidebarRowLayout";
import { SidebarThreadRow } from "~/components/sidebar/SidebarThreadRow";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { makeThreadFixture } from "~/test-fixtures";
import {
  ENVIRONMENT_ID,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";
import { ProjectFolderName } from "./ProjectFolderName";
import { ThreadRowDetailsRow } from "./ThreadRowDetailsRow";

// The socket is the only fake layer.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

const rowDetailOrder = (details: Element) =>
  Array.from(details.querySelectorAll<HTMLElement>("[data-row-detail]"), (item) => {
    return item.dataset.rowDetail;
  });

describe("project-organised sidebar", () => {
  it("shows the default second line and hides an item as soon as it is unticked", async () => {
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

    const row = page.getByTestId("sidebar-row-folder").filter({ hasText: thread.title });
    const details = row.getByTestId("thread-row-details");
    await expect.element(details).toBeVisible();
    // The provider icon appears once the server config names the thread's provider.
    await vi.waitFor(() => {
      expect(rowDetailOrder(details.element())).toEqual(["branch", "model", "providerIcon"]);
    });
    expect(details.element().querySelector('[data-row-detail="providerIcon"] svg')).not.toBeNull();
    await expect.element(details.getByText("main")).toBeVisible();
    // One machine, so its name stays off.
    await expect.element(details).not.toHaveTextContent("Render scenarios");

    // The settings row works on the same device settings as the sidebar.
    await using _settings = await render(<ThreadRowDetailsRow />, { router: false });
    await userEvent.click(page.getByRole("button", { name: "Thread row details: 6 of 8 on" }));
    await userEvent.click(page.getByRole("menuitemcheckbox", { name: "Branch" }));
    await expect.element(details.getByText("main")).not.toBeInTheDocument();
    expect(rowDetailOrder(details.element())).toEqual(["model", "providerIcon"]);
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
        onDragProject={undefined}
        draggedProject={undefined}
        onDropProject={() => {}}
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

  it("keeps project icon colour in settled rows at 80% opacity (100% when active)", async () => {
    const project = {
      id: ProjectId.make("newsletter"),
      environmentId: EnvironmentId.make("local"),
      title: "Newsletter App",
      workspaceRoot: "/projects/newsletter",
      repositoryIdentity: null,
      defaultModelSelection: null,
      scripts: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      projectIcon: { kind: "monogram", text: "NA", color: "amber" } as const,
    };
    const noop = () => {};
    const layout = resolveSidebarRowLayout({});
    const makeRow = (id: string, isActive: boolean, variant: "slim" | "outline" = "slim") => (
      <SidebarThreadRow
        preview
        thread={makeThreadFixture({
          environmentId: project.environmentId,
          projectId: project.id,
          id: ThreadId.make(id),
          title: `Settled ${id}`,
          settledOverride: "settled",
          settledAt: "2026-01-01T00:00:00.000Z",
        })}
        variant={variant}
        section="settled"
        layout={layout}
        variantAction="unsettle"
        settlementSupported
        snoozeSupported={false}
        pinningSupported={false}
        multiplePullRequestsSupported={false}
        isPinned={false}
        dropVerb={null}
        dragOverPinned={false}
        sweepAction={null}
        snoozedUntil={null}
        wokeAt={null}
        isActive={isActive}
        isRouteThread={isActive}
        readOpensPullRequestsInRightPanel={() => false}
        jumpLabel={null}
        environmentLabel={null}
        environmentMachine="server"
        project={project}
        projectDisplayName={project.title}
        providerEntryByInstanceId={new Map()}
        timestampFormat="24-hour"
        onThreadClick={noop}
        onThreadActivate={noop}
        onStartRename={noop}
        onRenameTitleChange={noop}
        onCommitRename={noop}
        onCancelRename={noop}
        isRenaming={false}
        renamingTitle=""
        onContextMenu={noop}
        onSettle={noop}
        onActionSweepStart={noop}
        onUnsettle={noop}
        onSnooze={noop}
        onUnsnooze={noop}
        onUnpin={noop}
        onAcknowledgeWoke={noop}
      />
    );

    await using screen = await render(
      <div data-app-sidebar="">
        <ProjectMonogram text="NA" color="amber" className="size-4" />
        <span data-testid="secondary-label-ref" className="text-secondary-label" />
        <ul>
          {makeRow("inactive", false)}
          {makeRow("active", true)}
          {makeRow("outline", false, "outline")}
        </ul>
      </div>,
    );

    const referenceSvg = screen.container.querySelector<SVGSVGElement>(
      '[data-app-sidebar] > [data-slot="project-monogram"] > svg',
    )!;
    const secondaryLabelColor = getComputedStyle(
      screen.getByTestId("secondary-label-ref").element(),
    ).color;
    const items = screen.container.querySelectorAll<HTMLLIElement>(
      '[data-sidebar-section="settled"]',
    );
    expect(items).toHaveLength(3);
    const [inactiveItem, activeItem, outlineItem] = items;

    const inactiveIcon = inactiveItem!.querySelector<HTMLElement>("[data-fork-project-icon]")!;
    const inactiveSvg = inactiveIcon.querySelector<SVGSVGElement>("svg")!;
    const inactiveTitle = screen.getByText("Settled inactive").element();
    const activeIcon = activeItem!.querySelector<HTMLElement>("[data-fork-project-icon]")!;
    const outlineIcon = outlineItem!.querySelector<HTMLElement>(
      '[data-fork-project-icon] > [data-slot="project-monogram"]',
    )!;
    const outlineSvg = outlineIcon.querySelector<SVGSVGElement>("svg")!;

    expect(getComputedStyle(inactiveIcon).filter).toBe("none");
    expect(getComputedStyle(inactiveIcon).opacity).toBe("0.8");
    expect(getComputedStyle(inactiveSvg).color).toBe(getComputedStyle(referenceSvg).color);
    expect(getComputedStyle(inactiveSvg).color).not.toBe(secondaryLabelColor);
    expect(getComputedStyle(inactiveTitle).color).toBe(secondaryLabelColor);

    expect(getComputedStyle(activeIcon).filter).toBe("none");
    expect(getComputedStyle(activeIcon).opacity).toBe("1");

    expect(getComputedStyle(outlineIcon).filter).toBe("none");
    expect(getComputedStyle(outlineIcon).opacity).toBe("0.8");
    expect(getComputedStyle(outlineSvg).color).toBe(getComputedStyle(referenceSvg).color);
  });

  it("keeps sidebar row colours unchanged when Appearance Contrast is above 100%", async () => {
    const root = document.documentElement;
    using _cleanup = {
      [Symbol.dispose]: () => {
        applyAppearanceContrast(root, 100);
        root.style.removeProperty("--sidebar-row-selected");
        root.style.removeProperty("--sidebar-row-active");
        root.style.removeProperty("--sidebar-row-hover");
      },
    };
    applyAppearanceContrast(root, 150);
    root.style.setProperty("--sidebar-row-selected", "rgb(11, 22, 33)");
    root.style.setProperty("--sidebar-row-active", "rgb(44, 55, 66)");
    root.style.setProperty("--sidebar-row-hover", "rgb(77, 88, 99)");

    await using screen = await render(
      <>
        <div data-testid="root-selected" className="bg-sidebar-row-selected" />
        <div data-testid="root-active" className="bg-sidebar-row-active" />
        <div data-testid="root-hover" className="bg-sidebar-row-hover" />
        <div
          data-app-sidebar=""
          style={
            {
              "--sidebar-row-selected": "rgb(10, 20, 30)",
              "--sidebar-row-active": "rgb(40, 50, 60)",
              "--sidebar-row-hover": "rgb(70, 80, 90)",
            } as CSSProperties
          }
        >
          <div data-testid="selected" className="bg-sidebar-row-selected" />
          <div data-testid="active" className="bg-sidebar-row-active" />
          <div data-testid="hover" className="bg-sidebar-row-hover" />
        </div>
      </>,
    );

    expect(getComputedStyle(screen.getByTestId("root-selected").element()).backgroundColor).toBe(
      "rgb(11, 22, 33)",
    );
    expect(getComputedStyle(screen.getByTestId("root-active").element()).backgroundColor).toBe(
      "rgb(44, 55, 66)",
    );
    expect(getComputedStyle(screen.getByTestId("root-hover").element()).backgroundColor).toBe(
      "rgb(77, 88, 99)",
    );
    expect(getComputedStyle(screen.getByTestId("selected").element()).backgroundColor).toBe(
      "rgb(10, 20, 30)",
    );
    expect(getComputedStyle(screen.getByTestId("active").element()).backgroundColor).toBe(
      "rgb(40, 50, 60)",
    );
    expect(getComputedStyle(screen.getByTestId("hover").element()).backgroundColor).toBe(
      "rgb(70, 80, 90)",
    );
  });
});
