import "~/index.css";

import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { RightPanelTabs } from "~/components/RightPanelTabs";
import type { RightPanelSurface } from "~/rightPanelStore";
import { render } from "../../test/render";

const BROWSER_SURFACE: RightPanelSurface = {
  id: "browser:tab-1",
  kind: "preview",
  resourceId: "tab-1",
};

it("offers the browser preview in the right panel, and a device or pull request tab only while its switch is on", async () => {
  const noop = () => {};
  await using screen = await render(
    <RightPanelTabs
      mode="inline"
      open
      keybindings={[]}
      getShortcutContext={() => ({
        terminalFocus: false,
        terminalOpen: false,
        previewFocus: false,
        previewOpen: true,
        isWeb: true,
        isDesktop: false,
      })}
      surfaces={[BROWSER_SURFACE]}
      environmentId={EnvironmentId.make("environment-local")}
      activeSurfaceId={BROWSER_SURFACE.id}
      pendingSurfaceIds={new Set()}
      previewSessions={{}}
      desktopByTabId={{}}
      terminalLabelsById={new Map()}
      onActivate={noop}
      onCloseSurface={noop}
      onCloseSelectedSurfaces={noop}
      onCloseOtherSurfaces={noop}
      onCloseSurfacesToRight={noop}
      onCloseAllSurfaces={noop}
      onCopyFilePath={noop}
      onAddBrowser={noop}
      onAddBrowserInProfile={noop}
      onAddTerminal={noop}
      onAddDiff={noop}
      onAddFiles={noop}
      onAddPullRequest={noop}
      onAddPullRequests={noop}
      onAddDevice={noop}
      browserAvailable
      terminalAvailable
      diffAvailable
      filesAvailable
      pullRequestAvailable
      pullRequestsAvailable
      deviceAvailable
    >
      {null}
    </RightPanelTabs>,
  );

  await userEvent.click(screen.getByRole("button", { name: "Add panel surface" }));

  await expect.element(page.getByRole("menuitem", { name: /^Browser/ })).toBeVisible();
  expect(page.getByRole("menuitem", { name: /^Device/ }).elements()).toHaveLength(
    forkPolicy.devices ? 1 : 0,
  );
  for (const name of [/^Pull request/, /^Linked items/]) {
    expect(page.getByRole("menuitem", { name }).elements()).toHaveLength(
      forkPolicy.pullRequestPages ? 1 : 0,
    );
  }
});
