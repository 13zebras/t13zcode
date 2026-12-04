import type { WorkEntryIconName } from "../components/chat/TimelineToolActivityIcon";

/** The colour kinds of work-log rows (fork/FORK.md, "Stream colours"); fork.css maps each to a variable. */
export const FORK_WORK_KINDS = [
  "read",
  "edit",
  "run",
  "search",
  "web",
  "tool",
  "agent",
  "thinking",
  "todo",
] as const;

export type ForkWorkKind = (typeof FORK_WORK_KINDS)[number];

export type ForkWorkStatus = "running" | "failed" | "waiting";

// Keyed by every icon a row can show, so a new upstream icon fails the typecheck until it is
// given a kind here. `null` keeps the row in its neutral colour.
const KIND_BY_ICON: Record<WorkEntryIconName, ForkWorkKind | null> = {
  eye: "read",
  "square-pen": "edit",
  terminal: "run",
  search: "search",
  globe: "web",
  browser: "web",
  bot: "agent",
  brain: "thinking",
  "list-todo": "todo",
  wrench: "tool",
  hammer: "tool",
  zap: "tool",
  code: "tool",
  computer: "tool",
  device: "tool",
  "pull-request": "tool",
  "t3-code": "tool",
  check: null,
  "circle-alert": null,
  "message-circle": null,
  x: null,
};

/**
 * A row's kind, from the icon the row shows. System notices and notifications borrow icons
 * without being that action (a monitor notice shows an eye), so they keep the neutral colour;
 * only a subagent's or a background command's notification keeps its kind.
 */
export function forkWorkKind(
  iconName: WorkEntryIconName | undefined,
  itemType?: string,
): ForkWorkKind | undefined {
  if (iconName === undefined || itemType === "system_notice") return undefined;
  if (itemType === "notification" && iconName !== "bot" && iconName !== "terminal") {
    return undefined;
  }
  return KIND_BY_ICON[iconName] ?? undefined;
}

/** A row's status. A failure wins; a thinking row keeps its own colour while it runs. */
export function forkWorkStatus(
  kind: ForkWorkKind | undefined,
  state: { failed?: boolean; running?: boolean; waiting?: boolean },
): ForkWorkStatus | undefined {
  if (state.failed) return "failed";
  if (state.waiting) return "waiting";
  if (state.running && kind !== "thinking") return "running";
  return undefined;
}

/** A todo step's status colour: done, active (running) or pending (anything else). */
export function forkTodoStatus(status: string): "done" | "active" | "pending" {
  return status === "completed" ? "done" : status === "running" ? "active" : "pending";
}
