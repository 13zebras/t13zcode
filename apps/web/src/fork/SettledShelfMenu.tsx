import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import { DEFAULT_T13Z_AUTO_ARCHIVE_SETTLED_DAYS } from "@t3tools/contracts/settings";
import { type M, msg, useGT } from "gt-react";
import { ArchiveIcon, CheckSquareIcon, ClockIcon, MoreHorizontalIcon } from "lucide-react";

import { Button } from "../components/ui/button";
import {
  Menu,
  MenuItem,
  MenuItemLabel,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../components/ui/menu";
import { usePrimarySettings } from "../hooks/useSettings";

export type SettledShelfAction = "select-settled" | "archive-older-settled" | "archive-all-settled";

export function buildSettledHeaderContextMenuItems(
  input: {
    readonly settledCount: number;
    readonly olderThanDays: number;
    readonly canOperate: boolean;
    readonly busy: boolean;
  },
  m: M,
): ReadonlyArray<ContextMenuItem<SettledShelfAction>> {
  return [
    {
      id: "select-settled",
      label: m(msg`Select settled threads`),
      icon: "circle-check",
      disabled: input.settledCount === 0 || input.busy,
    },
    {
      id: "archive-older-settled",
      label: m(msg`Archive settled older than ${{ days: input.olderThanDays }} days…`),
      icon: "clock",
      separatorBefore: true,
      disabled: input.settledCount === 0 || !input.canOperate || input.busy,
    },
    {
      id: "archive-all-settled",
      label: m(msg`Archive all settled (${{ count: input.settledCount }})…`),
      icon: "archive",
      disabled: input.settledCount === 0 || !input.canOperate || input.busy,
    },
  ];
}

export function SettledShelfMenuButton(props: {
  readonly settledCount: number;
  readonly canOperate: boolean;
  readonly onAction: (action: SettledShelfAction) => void;
}) {
  const gt = useGT();
  const olderThanDays =
    usePrimarySettings((settings) => settings.t13zAutoArchiveSettledAfterDays) ??
    DEFAULT_T13Z_AUTO_ARCHIVE_SETTLED_DAYS;
  if (props.settledCount === 0) return null;

  return (
    <span className="shrink-0 opacity-0 transition-opacity focus-within:opacity-100 has-[[data-popup-open]]:opacity-100 group-hover/section-header:opacity-100 group-focus-within/section-header:opacity-100">
      <Menu>
        <MenuTrigger
          render={
            <Button
              type="button"
              variant="ghost-muted"
              size="icon-xs"
              aria-label={gt`Settled threads actions`}
              data-testid="sidebar-settled-actions-trigger"
              onClick={(event) => event.stopPropagation()}
              onPointerDown={(event) => event.stopPropagation()}
            />
          }
        >
          <MoreHorizontalIcon aria-hidden className="size-3.5" />
        </MenuTrigger>
        <MenuPopup align="end" side="bottom" width="content">
          <MenuItem onClick={() => props.onAction("select-settled")}>
            <CheckSquareIcon aria-hidden />
            <MenuItemLabel>{gt`Select settled threads`}</MenuItemLabel>
          </MenuItem>
          <MenuSeparator />
          <MenuItem
            disabled={!props.canOperate}
            onClick={() => props.onAction("archive-older-settled")}
          >
            <ClockIcon aria-hidden />
            <MenuItemLabel>
              {gt`Archive settled older than ${{ days: olderThanDays }} days…`}
            </MenuItemLabel>
          </MenuItem>
          <MenuItem
            disabled={!props.canOperate}
            onClick={() => props.onAction("archive-all-settled")}
          >
            <ArchiveIcon aria-hidden />
            <MenuItemLabel>
              {gt`Archive all settled (${{ count: props.settledCount }})…`}
            </MenuItemLabel>
          </MenuItem>
        </MenuPopup>
      </Menu>
    </span>
  );
}
