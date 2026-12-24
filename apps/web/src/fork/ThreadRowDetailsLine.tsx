import { useAtomValue } from "@effect/atom-react";
import { formatDiffCount } from "@t3tools/client-runtime/diff-count";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { FolderGit2Icon, GitBranchIcon } from "lucide-react";
import { Fragment, type ReactNode } from "react";

import { EnvironmentMachineIcon } from "~/components/EnvironmentMachineIcon";
import { MiddleTruncate } from "~/components/ui/middle-truncate";
import { useClientSettings } from "~/hooks/useSettings";
import { environmentSummaries } from "~/state/presentation";
import { formatWorktreePathForDisplay } from "~/worktreeCleanup";
import { resolveThreadRowDetailsVisibility, type ThreadRowDetailsShown } from "./threadRowDetails";

const selectThreadRowDetailsItems = (settings: {
  readonly threadRowDetailsItems: Readonly<Record<string, boolean>>;
}) => settings.threadRowDetailsItems;

/** True while the sidebar can hold threads from more than one machine. */
export function useMultipleMachines() {
  return useAtomValue(environmentSummaries.identitiesAtom, (identities) => identities.length > 1);
}

export function useThreadRowDetailsVisibility() {
  const threadRowDetailsItems = useClientSettings(selectThreadRowDetailsItems);
  return resolveThreadRowDetailsVisibility({ threadRowDetailsItems }, useMultipleMachines());
}

/**
 * A thread row's second line. Left: branch, model with its provider icon, worktree, machine.
 * Right: terminal activity, badges, lines added and removed. It sets no height of its own, so
 * it grows with the font size.
 */
export function ThreadRowDetailsLine(props: {
  shown: ThreadRowDetailsShown;
  branch: string | null;
  modelLabel: string;
  providerIcon: ReactNode;
  worktreePath: string | null;
  machineLabel: string | null;
  machineKind: EnvironmentMachineKind;
  terminal: ReactNode;
  badges: ReactNode;
  diff: { insertions: number; deletions: number } | null;
}) {
  const { shown } = props;
  const providerIcon = shown.providerIcon ? (
    <span
      aria-hidden
      data-row-detail="providerIcon"
      className="pointer-events-none inline-flex shrink-0 items-center gap-1"
    >
      {props.providerIcon}
    </span>
  ) : null;
  const groups: Array<{ key: string; node: ReactNode }> = [];
  if (shown.branch && props.branch !== null) {
    groups.push({
      key: "branch",
      node: (
        <span data-row-detail="branch" className="flex min-w-0 items-center gap-1">
          <GitBranchIcon aria-hidden className="size-3 shrink-0 text-icon-muted" />
          <MiddleTruncate value={props.branch} />
        </span>
      ),
    });
  }
  if (shown.model) {
    groups.push({
      key: "model",
      node: (
        <span className="flex min-w-0 items-center gap-1">
          <span data-row-detail="model" className="min-w-0 truncate">
            {props.modelLabel}
          </span>
          {providerIcon}
        </span>
      ),
    });
  } else if (providerIcon !== null) {
    groups.push({ key: "providerIcon", node: providerIcon });
  }
  if (shown.worktree && props.worktreePath !== null) {
    groups.push({
      key: "worktree",
      node: (
        <span data-row-detail="worktree" className="flex min-w-0 items-center gap-1">
          <FolderGit2Icon aria-hidden className="size-3 shrink-0 text-icon-muted" />
          <MiddleTruncate value={formatWorktreePathForDisplay(props.worktreePath.trim())} />
        </span>
      ),
    });
  }
  if (shown.machine && props.machineLabel !== null) {
    groups.push({
      key: "machine",
      node: (
        <span data-row-detail="machine" className="flex min-w-0 items-center gap-1">
          <EnvironmentMachineIcon
            aria-hidden
            kind={props.machineKind}
            className="size-3.5 shrink-0 text-icon-muted"
          />
          <span className="min-w-0 truncate">{props.machineLabel}</span>
        </span>
      ),
    });
  }
  return (
    <div
      data-testid="thread-row-details"
      className="mt-0.5 flex min-w-0 items-center gap-1.5 text-secondary-label text-xs"
    >
      <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
        {groups.map((group, index) => (
          <Fragment key={group.key}>
            {index > 0 ? (
              <span aria-hidden className="shrink-0 text-icon-muted">
                ·
              </span>
            ) : null}
            {group.node}
          </Fragment>
        ))}
      </span>
      {shown.terminal ? props.terminal : null}
      {shown.badges ? props.badges : null}
      {shown.diff && props.diff ? (
        <span className="shrink-0 font-mono">
          <span className="text-diff-addition-foreground">
            +{formatDiffCount(props.diff.insertions)}
          </span>{" "}
          <span className="text-diff-deletion-foreground">
            −{formatDiffCount(props.diff.deletions)}
          </span>
        </span>
      ) : null}
    </div>
  );
}
