import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { ClockIcon, FlagIcon, MessageSquareIcon } from "lucide-react";

import { ThreadDetailsSection } from "../components/chat/ThreadDetailsSection";
import {
  THREAD_DETAILS_PANEL_ICON_CLASS,
  THREAD_DETAILS_PANEL_LOCKED_ROW_CLASS,
} from "../components/chat/threadDetailsPanelStyles";
import { usePrimarySettings } from "../hooks/useSettings";
import { cn } from "../lib/utils";
import { useQuietThreadShell } from "../state/entities";
import { formatForkMessageTimestamp } from "./messageTimestamp";

/** When the thread started, when its last prompt was sent, and when its last turn finished. */
export function ThreadDetailsTimes({ threadRef }: { readonly threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const shell = useQuietThreadShell(threadRef);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  if (shell === null) return null;
  const { latestRun, runtime } = shell;
  const running = threadRuntimeIsActive(runtime);
  const rows = [
    { icon: ClockIcon, label: gt`Thread start`, at: shell.createdAt },
    {
      icon: MessageSquareIcon,
      label: gt`Last prompt`,
      // Wakes and messages from other agents also move latestUserMessageAt.
      at: shell.latestUserAuthoredMessageAt ?? shell.latestUserMessageAt,
    },
    running
      ? {
          icon: FlagIcon,
          label: gt`Running since`,
          at: runtime?.activityStartedAt ?? latestRun?.startedAt,
        }
      : { icon: FlagIcon, label: gt`Thread end`, at: latestRun?.completedAt },
  ];
  return (
    <ThreadDetailsSection
      headingId="thread-details-times-heading"
      title={gt`Thread times`}
      showHeading={false}
    >
      <div className="flex flex-col">
        {rows.map(({ icon: Icon, label, at }) =>
          at ? (
            <div
              key={label}
              className={cn(THREAD_DETAILS_PANEL_LOCKED_ROW_CLASS, "flex items-center")}
            >
              <Icon className={THREAD_DETAILS_PANEL_ICON_CLASS} aria-hidden />
              <span className="min-w-0 truncate">{label}</span>
              <span className="ms-auto shrink-0 tabular-nums">
                {formatForkMessageTimestamp(at, timestampFormat, "short")}
              </span>
            </div>
          ) : null,
        )}
      </div>
    </ThreadDetailsSection>
  );
}
