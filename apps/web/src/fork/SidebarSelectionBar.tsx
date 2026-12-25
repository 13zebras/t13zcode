import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  threadRuntimeCanArchive,
  type EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { T, part, plural, useGT } from "gt-react";
import { ArchiveIcon, Trash2Icon, XIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "../components/ui/button";
import { useThreadSelectionStore } from "../threadSelectionStore";

export function SidebarSelectionBar(props: {
  readonly visible: boolean;
  readonly threadByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly settledThreadKeys: readonly string[];
  readonly allThreadKeys: readonly string[];
  readonly hasHiddenSettled: boolean;
  readonly canOperateThreads: (threads: readonly EnvironmentThreadShell[]) => boolean;
  readonly onArchive: (threadKeys: readonly string[]) => Promise<void>;
  readonly onDelete: (threadKeys: readonly string[]) => Promise<void>;
}) {
  const gt = useGT();
  const selectionMode = useThreadSelectionStore((s) => s.selectionMode);
  const selectionScope = useThreadSelectionStore((s) => s.selectionScope);
  const selectedThreadKeys = useThreadSelectionStore((s) => s.selectedThreadKeys);
  const selectThreads = useThreadSelectionStore((s) => s.selectThreads);
  const clearSelection = useThreadSelectionStore((s) => s.clearSelection);
  const [busy, setBusy] = useState(false);

  if (!props.visible || (!selectionMode && selectedThreadKeys.size === 0)) {
    return null;
  }

  const selectedThreads = [...selectedThreadKeys].flatMap((key) => {
    const thread = props.threadByKey.get(key);
    return thread ? [thread] : [];
  });
  const archivableThreads = selectedThreads.filter((thread) =>
    threadRuntimeCanArchive(thread.runtime),
  );
  const selectableKeys =
    selectionScope === "settled" ? props.settledThreadKeys : props.allThreadKeys;
  const allSelectableSelected =
    selectableKeys.length > 0 && selectableKeys.every((key) => selectedThreadKeys.has(key));
  const selectedKeys = selectedThreads.map((thread) =>
    scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id)),
  );
  const canArchive = archivableThreads.length > 0 && props.canOperateThreads(archivableThreads);
  const canDelete = selectedThreads.length > 0 && props.canOperateThreads(selectedThreads);

  const runAction = (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    void action().finally(() => setBusy(false));
  };

  return (
    <div
      data-thread-selection-safe
      data-testid="sidebar-selection-bar"
      className="flex shrink-0 flex-col gap-1.5 border-t border-sidebar-border bg-sidebar px-2.5 py-2"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-xs font-medium text-sidebar-foreground tabular-nums">
          {selectedThreads.length === 0
            ? gt`Select threads`
            : gt`${plural(
                { count: selectedThreads.length },
                {
                  one: part`${{ count: selectedThreads.length }} selected`,
                  other: part`${{ count: selectedThreads.length }} selected`,
                },
              )}`}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          {selectableKeys.length > 0 ? (
            <Button
              type="button"
              size="xs"
              variant="ghost-muted"
              disabled={busy}
              onClick={() => selectThreads(allSelectableSelected ? [] : selectableKeys)}
            >
              {allSelectableSelected ? (
                <T>Clear</T>
              ) : selectionScope === "settled" && props.hasHiddenSettled ? (
                <T>Select visible</T>
              ) : (
                <T>Select all</T>
              )}
            </Button>
          ) : null}
          <Button
            type="button"
            size="icon-xs"
            variant="ghost-muted"
            disabled={busy}
            aria-label={gt`Exit selection mode`}
            onClick={clearSelection}
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      </div>
      <div className="flex items-center gap-1.5">
        <Button
          type="button"
          size="xs"
          variant="outline"
          className="flex-1"
          disabled={busy || !canArchive}
          onClick={() => runAction(() => props.onArchive(selectedKeys))}
        >
          <ArchiveIcon className="size-3.5" />
          {archivableThreads.length > 0
            ? gt`Archive (${{ count: archivableThreads.length }})`
            : gt`Archive`}
        </Button>
        <Button
          type="button"
          size="xs"
          variant="destructive-outline"
          disabled={busy || !canDelete}
          aria-label={gt`Delete selected threads`}
          onClick={() => runAction(() => props.onDelete(selectedKeys))}
        >
          <Trash2Icon className="size-3.5" />
          <T>Delete</T>
        </Button>
      </div>
    </div>
  );
}
