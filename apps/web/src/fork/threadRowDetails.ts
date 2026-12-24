import type { ClientSettings } from "@t3tools/contracts/settings";
import { msg } from "gt-react";

// Ids are stored in client settings, so never rename one. The order is the order on the row and
// in the menu: the left side, then the right side.
export const THREAD_ROW_DETAILS_ITEMS = [
  { id: "branch", label: msg("Branch"), defaultVisible: true },
  { id: "model", label: msg("Model"), defaultVisible: true },
  { id: "providerIcon", label: msg("Provider icon"), defaultVisible: true },
  { id: "worktree", label: msg("Worktree folder"), defaultVisible: false },
  // Off by default, but shown while more than one machine is added; see `defaultVisible`.
  { id: "machine", label: msg("Machine name"), defaultVisible: false },
  { id: "terminal", label: msg("Terminal activity"), defaultVisible: true },
  { id: "badges", label: msg("Pull request and issue badges"), defaultVisible: true },
  { id: "diff", label: msg("Lines added and removed"), defaultVisible: true },
] as const;

export type ThreadRowDetailsItem = (typeof THREAD_ROW_DETAILS_ITEMS)[number];
export type ThreadRowDetailsItemId = ThreadRowDetailsItem["id"];
export type ThreadRowDetailsVisibility = Readonly<Record<ThreadRowDetailsItemId, boolean>>;

type ThreadRowDetailsSettings = Pick<ClientSettings, "threadRowDetailsItems">;

function defaultVisible(item: ThreadRowDetailsItem, multipleMachines: boolean) {
  return item.id === "machine" ? multipleMachines : item.defaultVisible;
}

export function resolveThreadRowDetailsVisibility(
  settings: ThreadRowDetailsSettings,
  multipleMachines: boolean,
): ThreadRowDetailsVisibility {
  return Object.fromEntries(
    THREAD_ROW_DETAILS_ITEMS.map((item) => [
      item.id,
      settings.threadRowDetailsItems[item.id] ?? defaultVisible(item, multipleMachines),
    ]),
  ) as Record<ThreadRowDetailsItemId, boolean>;
}

/**
 * Stores only choices that differ from the default. For the machine name that default follows
 * the number of machines, so a stored choice there overrides the automatic one either way.
 */
export function setThreadRowDetailsItem(
  settings: ThreadRowDetailsSettings,
  item: ThreadRowDetailsItem,
  visible: boolean,
  multipleMachines: boolean,
): ClientSettings["threadRowDetailsItems"] {
  const { [item.id]: _previous, ...rest } = settings.threadRowDetailsItems;
  return visible === defaultVisible(item, multipleMachines)
    ? rest
    : { ...rest, [item.id]: visible };
}

export function isDefaultThreadRowDetails(settings: ThreadRowDetailsSettings) {
  return THREAD_ROW_DETAILS_ITEMS.every(
    (item) => settings.threadRowDetailsItems[item.id] === undefined,
  );
}

export const RESET_THREAD_ROW_DETAILS_ITEMS = {
  threadRowDetailsItems: {},
} satisfies Partial<ClientSettings>;

/** What one thread has to show; the model always has a label. */
export interface ThreadRowDetailsData {
  readonly branch: string | null;
  readonly worktreePath: string | null;
  readonly machineLabel: string | null;
  readonly hasTerminalActivity: boolean;
  readonly hasBadges: boolean;
  readonly hasDiff: boolean;
}

/**
 * Which items a row draws. `empty` collapses the row to one line; the provider icon alone does
 * not hold the second line open, it moves up to the title line instead.
 */
export function resolveThreadRowDetails(
  visibility: ThreadRowDetailsVisibility,
  data: ThreadRowDetailsData,
) {
  const shown = {
    branch: visibility.branch && data.branch !== null && data.branch.trim() !== "",
    model: visibility.model,
    providerIcon: visibility.providerIcon,
    worktree: visibility.worktree && data.worktreePath !== null && data.worktreePath.trim() !== "",
    machine: visibility.machine && data.machineLabel !== null,
    terminal: visibility.terminal && data.hasTerminalActivity,
    badges: visibility.badges && data.hasBadges,
    diff: visibility.diff && data.hasDiff,
  } satisfies Record<ThreadRowDetailsItemId, boolean>;
  const empty =
    !shown.branch &&
    !shown.model &&
    !shown.worktree &&
    !shown.machine &&
    !shown.terminal &&
    !shown.badges &&
    !shown.diff;
  return { shown, empty };
}

export type ThreadRowDetailsShown = ReturnType<typeof resolveThreadRowDetails>["shown"];
