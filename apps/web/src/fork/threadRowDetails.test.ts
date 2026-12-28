import { describe, expect, it } from "vite-plus/test";

import { searchSettings } from "~/components/settings/settingsSearch";

import {
  isDefaultThreadRowDetails,
  resolveThreadRowDetails,
  resolveThreadRowDetailsVisibility,
  setThreadRowDetailsItem,
  THREAD_ROW_DETAILS_ITEMS,
  type ThreadRowDetailsData,
} from "./threadRowDetails";

const item = (id: (typeof THREAD_ROW_DETAILS_ITEMS)[number]["id"]) =>
  THREAD_ROW_DETAILS_ITEMS.find((entry) => entry.id === id)!;

const fullData: ThreadRowDetailsData = {
  branch: "feature/sidebar",
  worktreePath: "/Users/me/.t3/worktrees/repo/abc",
  machineLabel: "Studio",
  hasTerminalActivity: true,
  hasBadges: true,
  hasDiff: true,
};

const noData: ThreadRowDetailsData = {
  branch: null,
  worktreePath: null,
  machineLabel: "Studio",
  hasTerminalActivity: false,
  hasBadges: false,
  hasDiff: false,
};

describe("thread row details", () => {
  it("keeps the agreed order: left side, then right side", () => {
    expect(THREAD_ROW_DETAILS_ITEMS.map((entry) => entry.id)).toEqual([
      "branch",
      "model",
      "providerIcon",
      "worktree",
      "machine",
      "terminal",
      "badges",
      "diff",
    ]);
  });

  it("shows branch, model, provider icon and the right side by default, without worktree or machine", () => {
    const visibility = resolveThreadRowDetailsVisibility({ threadRowDetailsItems: {} }, false);
    expect(resolveThreadRowDetails(visibility, fullData)).toEqual({
      shown: {
        branch: true,
        model: true,
        providerIcon: true,
        worktree: false,
        machine: false,
        terminal: true,
        badges: true,
        diff: true,
      },
      empty: false,
    });
  });

  it("shows the machine name by itself while more than one machine is added", () => {
    const one = resolveThreadRowDetailsVisibility({ threadRowDetailsItems: {} }, false);
    const two = resolveThreadRowDetailsVisibility({ threadRowDetailsItems: {} }, true);
    expect(one.machine).toBe(false);
    expect(two.machine).toBe(true);
  });

  it.each([
    { stored: true, multipleMachines: false, visible: true },
    { stored: false, multipleMachines: true, visible: false },
  ])("lets a stored machine choice override the automatic one: %o", (row) => {
    const visibility = resolveThreadRowDetailsVisibility(
      { threadRowDetailsItems: { machine: row.stored } },
      row.multipleMachines,
    );
    expect(visibility.machine).toBe(row.visible);
  });

  it("stores only choices that differ from the default", () => {
    const none = { threadRowDetailsItems: {} };
    expect(setThreadRowDetailsItem(none, item("branch"), false, false)).toEqual({ branch: false });
    expect(setThreadRowDetailsItem(none, item("branch"), true, false)).toEqual({});
    expect(
      setThreadRowDetailsItem(
        { threadRowDetailsItems: { branch: false } },
        item("branch"),
        true,
        false,
      ),
    ).toEqual({});
    // The machine default follows the number of machines.
    expect(setThreadRowDetailsItem(none, item("machine"), true, false)).toEqual({ machine: true });
    expect(setThreadRowDetailsItem(none, item("machine"), true, true)).toEqual({});
    expect(setThreadRowDetailsItem(none, item("machine"), false, true)).toEqual({ machine: false });
  });

  it("is default only with no stored choices for known items", () => {
    expect(isDefaultThreadRowDetails({ threadRowDetailsItems: {} })).toBe(true);
    expect(isDefaultThreadRowDetails({ threadRowDetailsItems: { retired: true } })).toBe(true);
    expect(isDefaultThreadRowDetails({ threadRowDetailsItems: { diff: false } })).toBe(false);
  });

  it("hides each item that is switched off", () => {
    for (const entry of THREAD_ROW_DETAILS_ITEMS) {
      const visibility = resolveThreadRowDetailsVisibility(
        { threadRowDetailsItems: { worktree: true, machine: true, [entry.id]: false } },
        false,
      );
      const { shown } = resolveThreadRowDetails(visibility, fullData);
      expect(shown[entry.id]).toBe(false);
      for (const other of THREAD_ROW_DETAILS_ITEMS) {
        if (other.id !== entry.id) expect(shown[other.id]).toBe(true);
      }
    }
  });

  it("skips items the thread has no data for", () => {
    const visibility = resolveThreadRowDetailsVisibility(
      { threadRowDetailsItems: { worktree: true } },
      false,
    );
    const { shown } = resolveThreadRowDetails(visibility, {
      ...noData,
      branch: "  ",
      worktreePath: "",
    });
    expect(shown.branch).toBe(false);
    expect(shown.worktree).toBe(false);
    expect(shown.model).toBe(true);
  });

  it("collapses to one line when nothing but the provider icon would show", () => {
    const visibility = resolveThreadRowDetailsVisibility(
      { threadRowDetailsItems: { model: false } },
      false,
    );
    expect(resolveThreadRowDetails(visibility, noData)).toEqual({
      shown: {
        branch: false,
        model: false,
        providerIcon: true,
        worktree: false,
        machine: false,
        terminal: false,
        badges: false,
        diff: false,
      },
      empty: true,
    });
  });

  it("keeps the second line for the model alone", () => {
    const visibility = resolveThreadRowDetailsVisibility({ threadRowDetailsItems: {} }, false);
    expect(resolveThreadRowDetails(visibility, noData).empty).toBe(false);
  });

  it("finds Thread row details under the Interface subsection heading", () => {
    expect(searchSettings("Interface").map((item) => item.id)).toContain("thread-row-details");
  });
});
