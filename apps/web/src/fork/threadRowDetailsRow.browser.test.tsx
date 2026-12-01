import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
import { render } from "../../test/render";
import { ThreadRowDetailsLine } from "./ThreadRowDetailsLine";
import { ThreadRowDetailsRow } from "./ThreadRowDetailsRow";
import { resolveThreadRowDetails, THREAD_ROW_DETAILS_ITEMS } from "./threadRowDetails";

// The row is hidden while `forkPolicy.threadRowDetails` is off; this tests the kept component.
vi.mock("@t3tools/shared/fork/policy", async (load) =>
  (await import("@t3tools/shared/fork/testing")).withUpstreamPolicy(await load()),
);

it("stores an unticked item and counts the items left on", async () => {
  __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS });
  await using _row = await render(<ThreadRowDetailsRow />, { router: false });
  await userEvent.click(page.getByRole("button", { name: "Thread row details: 6 of 8 on" }));
  await userEvent.click(page.getByRole("menuitemcheckbox", { name: "Branch" }));
  expect(getClientSettings().threadRowDetailsItems).toEqual({ branch: false });
});

const drawLine = (
  visibility: Partial<Record<(typeof THREAD_ROW_DETAILS_ITEMS)[number]["id"], boolean>>,
) => {
  const { shown } = resolveThreadRowDetails(
    {
      branch: true,
      model: true,
      providerIcon: true,
      worktree: false,
      machine: false,
      terminal: true,
      badges: true,
      diff: true,
      ...visibility,
    },
    {
      branch: "main",
      worktreePath: null,
      machineLabel: null,
      hasTerminalActivity: false,
      hasBadges: false,
      hasDiff: false,
    },
  );
  return (
    <ThreadRowDetailsLine
      shown={shown}
      branch="main"
      modelLabel="Sonnet"
      providerIcon={<svg />}
      worktreePath={null}
      machineLabel={null}
      machineKind="laptop"
      terminal={null}
      badges={null}
      diff={null}
    />
  );
};

it("draws the second line's items in order and drops an unticked one", async () => {
  await using _line = await render(drawLine({}), { router: false });
  const items = () =>
    Array.from(
      document.querySelectorAll<HTMLElement>("[data-row-detail]"),
      (item) => item.dataset.rowDetail,
    );
  expect(items()).toEqual(["branch", "model", "providerIcon"]);
  await _line.rerender(drawLine({ branch: false }));
  expect(items()).toEqual(["model", "providerIcon"]);
});
