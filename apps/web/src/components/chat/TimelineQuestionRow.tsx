import {
  getQuestionAnswerHistory,
  getQuestionTextPreview,
  userInputRequestQuestions,
} from "@t3tools/client-runtime/work-log/user-input";
import type { OrchestrationV2TurnItem } from "@t3tools/contracts/orchestrationV2";
import type { UserInputAttachmentAnswerPayload } from "@t3tools/contracts/providerPolicy";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { useSyncLayout } from "@legendapp/list/react";
import * as DateTime from "effect/DateTime";
import { T, Var, useGT, useMessages } from "gt-react";
import { ChevronRightIcon, MessageCircleIcon } from "lucide-react";
import { memo, use, useId, useState, type KeyboardEvent, type MouseEvent } from "react";

import { useAssetUrls } from "../../assets/assetUrls";
import {
  formatForkMessageTimestamp,
  useForkThreadTimestampPattern,
} from "../../fork/messageTimestamp";
import { SideThreadsOpenContext } from "../../hooks/useSideThreadTrigger";
import { cn } from "~/lib/utils";
import type { PendingUserInput } from "../../session-logic";
import { formatShortTimestamp, parseTimestampDate } from "../../timestampFormat";
import { findRevealRef } from "./markdownFindContext";
import { ThreadNameLink } from "./ThreadNameLink";
import { TimelineRowCtx, WorkGroupViewCtx, type TimelineWorkEntry } from "./timelineRowContext";

function questionPromptText(
  questions: ReadonlyArray<{ readonly question: string }> | undefined,
  answer: UserInputAttachmentAnswerPayload | undefined,
  fallback: string,
): string {
  const fromAnswer = answer ? getQuestionTextPreview(answer) : "";
  if (fromAnswer) return fromAnswer;
  const fromQuestions =
    questions
      ?.map((question) => question.question.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join(" · ") ?? "";
  return fromQuestions || fallback;
}

function questionWaitDuration(
  askedAt: string | null | undefined,
  resolvedAt: string | null | undefined,
  resolve: ReturnType<typeof useMessages>,
): string | null {
  if (!askedAt || !resolvedAt) return null;
  const start = parseTimestampDate(askedAt);
  const end = parseTimestampDate(resolvedAt);
  if (!start || !end) return null;
  const elapsedMs = end.getTime() - start.getTime();
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return null;
  return formatDuration(elapsedMs, resolve);
}

/**
 * Renders an answered, pending, or dismissed question (`user_input_request`) as its own accented
 * box in the timeline, with an answered/dismissed timestamp and wait duration underneath.
 */
export const TimelineQuestionRow = memo(function TimelineQuestionRow({
  workEntry,
  displayLabel,
  groupAnchorKey,
  pendingUserInput,
}: {
  readonly workEntry: TimelineWorkEntry;
  readonly displayLabel?: string | undefined;
  readonly groupAnchorKey?: string | undefined;
  readonly pendingUserInput?: PendingUserInput | undefined;
}) {
  const ctx = use(TimelineRowCtx);
  const groupView = use(WorkGroupViewCtx);
  const canOpenThreads = use(SideThreadsOpenContext);
  const gt = useGT();
  const m = useMessages();
  const timestampPattern = useForkThreadTimestampPattern();
  const syncLayout = useSyncLayout();
  const detailsId = useId();

  const expandedEntries =
    groupView?.state.expandedEntries ?? ctx.workGroupViewState.expandedEntries;
  const [expanded, setExpanded] = useState(() => expandedEntries.has(workEntry.id));

  const item = workEntry.projectedItem?.item;
  const userInputItem:
    | Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>
    | undefined = item?.type === "user_input_request" ? item : undefined;
  const questions =
    pendingUserInput?.questions ?? userInputRequestQuestions(workEntry.structuredPayload);
  const answer = workEntry.questionAnswer;

  const state: "answered" | "pending" | "dismissed" =
    answer !== undefined ? "answered" : pendingUserInput !== undefined ? "pending" : "dismissed";

  const prompt = questionPromptText(
    questions,
    answer,
    displayLabel || workEntry.label || gt`Question`,
  );
  const answerPreview = answer ? getQuestionAnswerHistory(answer, questions, m).preview : null;
  const canExpand = state === "answered" || (state === "dismissed" && (questions?.length ?? 0) > 0);

  const toggleExpanded = () => {
    if (!canExpand) return;
    const next = !expanded;
    if (groupView) groupView.onToggleEntry();
    else if (groupAnchorKey !== undefined) ctx.onToggleWorkEntry(groupAnchorKey);
    if (next) expandedEntries.add(workEntry.id);
    else expandedEntries.delete(workEntry.id);
    setExpanded(next);
    syncLayout();
  };

  const handleToggleClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!canExpand) return;
    const selection = event.currentTarget.ownerDocument.defaultView?.getSelection();
    if (selection && !selection.isCollapsed) return;
    toggleExpanded();
  };

  const handleToggleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!canExpand) return;
    if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      toggleExpanded();
    }
  };

  const askedAt =
    pendingUserInput?.createdAt ??
    (userInputItem?.startedAt ? DateTime.formatIso(userInputItem.startedAt) : workEntry.createdAt);
  const resolvedAt = userInputItem?.completedAt
    ? DateTime.formatIso(userInputItem.completedAt)
    : userInputItem?.updatedAt
      ? DateTime.formatIso(userInputItem.updatedAt)
      : workEntry.createdAt;
  const formattedResolvedAt =
    state === "pending" ? "" : formatForkMessageTimestamp(resolvedAt, timestampPattern);
  const waitDuration = state === "pending" ? null : questionWaitDuration(askedAt, resolvedAt, m);
  const shortAskedAt = formatShortTimestamp(askedAt, ctx.timestampFormat);

  const answeredBy = state === "answered" && canOpenThreads ? userInputItem?.answeredBy : undefined;
  const accessibleLabel = [
    prompt,
    answerPreview ?? (state === "dismissed" ? gt`Dismissed without answering` : null),
  ]
    .filter(Boolean)
    .join(": ");

  return (
    <div
      className="mt-4 mb-2.5"
      data-work-entry-id={workEntry.id}
      data-v2-item-type={item?.type}
      data-v2-item-visibility={workEntry.projectedItem?.visibility}
      data-fork-question-block=""
    >
      <div
        data-fork-box="question"
        data-fork-question-state={state}
        data-fork-question-interactive={canExpand ? "" : undefined}
        data-expanded={canExpand ? String(expanded) : undefined}
        className="w-full min-w-0 rounded-md border border-border bg-card/60 px-2.5 py-1.5 text-sm leading-relaxed transition-colors"
      >
        <div className="flex min-h-6 min-w-0 items-center gap-2">
          {/* Disclosure lives on the header control so sibling responder links and details stay interactive. */}
          <div
            role={canExpand ? "button" : undefined}
            tabIndex={canExpand ? 0 : undefined}
            aria-expanded={canExpand ? expanded : undefined}
            aria-controls={canExpand ? detailsId : undefined}
            aria-label={canExpand ? accessibleLabel : undefined}
            onClick={canExpand ? handleToggleClick : undefined}
            onKeyDown={canExpand ? handleToggleKeyDown : undefined}
            className={cn(
              "flex min-w-0 flex-1 items-center gap-2 rounded-sm",
              canExpand &&
                "cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
            )}
          >
            <span
              data-fork-box-icon=""
              aria-hidden
              className="flex size-4.5 shrink-0 items-center justify-center text-muted-foreground"
            >
              <MessageCircleIcon className="block size-4 shrink-0 stroke-2" />
            </span>
            <div className="flex min-w-0 flex-1 items-baseline gap-2 overflow-hidden">
              <span
                data-fork-box-title=""
                className={cn(
                  "min-w-0 truncate font-medium text-foreground",
                  state === "pending" ? "flex-1" : "max-w-[44%] shrink",
                )}
              >
                {prompt}
              </span>
              {state === "answered" && answerPreview ? (
                <span
                  dir="auto"
                  className={cn(
                    "min-w-0 flex-1 truncate transition-colors",
                    expanded ? "text-muted-foreground" : "text-foreground",
                  )}
                >
                  {answerPreview}
                </span>
              ) : state === "dismissed" ? (
                <span className="min-w-0 flex-1 truncate italic text-muted-foreground">
                  <T>Dismissed without answering</T>
                </span>
              ) : null}
            </div>
            {state === "pending" ? (
              <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground tabular-nums">
                <span
                  data-fork-question-pill=""
                  className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 text-2xs font-medium text-foreground"
                >
                  <span
                    data-fork-question-dot=""
                    aria-hidden
                    className="size-1.5 rounded-full bg-primary"
                  />
                  <T>Waiting for answer</T>
                </span>
                <span>{shortAskedAt}</span>
              </span>
            ) : !answeredBy ? (
              <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground tabular-nums">
                <span>{state === "dismissed" ? <T>Dismissed</T> : <T>Answered</T>}</span>
                {canExpand ? (
                  <span
                    data-fork-box-chevron=""
                    aria-hidden
                    className="flex size-4 shrink-0 items-center justify-center"
                  >
                    <ChevronRightIcon
                      className={cn(
                        "size-3.5 shrink-0 transition-transform duration-150",
                        expanded && "rotate-90",
                      )}
                    />
                  </span>
                ) : null}
              </span>
            ) : null}
          </div>

          {answeredBy ? (
            <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground tabular-nums">
              <span className="flex min-w-0 items-baseline gap-1">
                <T context="the thread's name follows">
                  <span className="shrink-0">answered by</span>{" "}
                  <Var>
                    <ThreadNameLink
                      environmentId={ctx.activeThreadEnvironmentId}
                      reference={answeredBy}
                      onOpenThread={ctx.onOpenThread}
                    />
                  </Var>
                </T>
              </span>
              {canExpand ? (
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={detailsId}
                  aria-label={accessibleLabel}
                  onClick={toggleExpanded}
                  data-fork-box-chevron=""
                  className="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
                >
                  <ChevronRightIcon
                    aria-hidden
                    className={cn(
                      "size-3.5 shrink-0 transition-transform duration-150",
                      expanded && "rotate-90",
                    )}
                  />
                </button>
              ) : null}
            </span>
          ) : null}
        </div>

        <div id={canExpand ? detailsId : undefined}>
          {(expanded || ctx.findActive) && answer ? (
            <QuestionBoxAnswerHistory
              answer={answer}
              questions={questions}
              hidden={!expanded}
              revealRef={findRevealRef(() => {
                if (!expanded) toggleExpanded();
              })}
            />
          ) : null}

          {expanded && state === "dismissed" && questions && questions.length > 0 ? (
            <div
              data-fork-question-expanded=""
              className="ms-6.5 mt-2 space-y-2.5 border-t border-border/60 pt-2 select-text"
            >
              {questions.map((question, index) => (
                <div key={question.id} className="space-y-1">
                  <p
                    data-fork-question-prompt-text=""
                    className="whitespace-pre-wrap text-xs text-muted-foreground"
                  >
                    {questions.length > 1 ? `${index + 1}. ` : ""}
                    {question.question}
                  </p>
                  {question.options.length > 0 ? (
                    <ul className="ms-3 space-y-0.5 text-xs text-muted-foreground">
                      {question.options.map((option) => (
                        <li key={option.label}>• {option.label}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {state !== "pending" ? (
        <div
          className="mt-1.5 flex flex-wrap items-center gap-2 ps-2.5 text-xs tabular-nums"
          data-fork-question-meta=""
        >
          <span className="text-muted-foreground">
            {state === "dismissed" ? <T>Dismissed</T> : <T>Answered</T>}
          </span>
          {formattedResolvedAt ? (
            <span className="text-muted-foreground" data-fork-message-time="">
              {formattedResolvedAt}
            </span>
          ) : null}
          {waitDuration ? (
            <span className="text-muted-foreground">
              <T>
                · waited <Var>{waitDuration}</Var>
              </T>
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});

/** Fallback pending box rendered in the timeline footer before a turn item is projected. */
export const TimelinePendingQuestionRow = memo(function TimelinePendingQuestionRow({
  pendingUserInput,
}: {
  readonly pendingUserInput: PendingUserInput;
}) {
  const ctx = use(TimelineRowCtx);
  const gt = useGT();
  const prompt = questionPromptText(pendingUserInput.questions, undefined, gt`Input requested`);
  const shortAskedAt = formatShortTimestamp(pendingUserInput.createdAt, ctx.timestampFormat);

  return (
    <div className="mt-4 mb-2.5" data-v2-item-type="user_input_request" data-fork-question-block="">
      <div
        data-fork-box="question"
        data-fork-question-state="pending"
        className="w-full min-w-0 rounded-md border border-border bg-card/60 px-2.5 py-1.5 text-sm leading-relaxed"
      >
        <div className="flex min-h-6 min-w-0 items-center gap-2">
          <span
            data-fork-box-icon=""
            aria-hidden
            className="flex size-4.5 shrink-0 items-center justify-center text-muted-foreground"
          >
            <MessageCircleIcon className="block size-4 shrink-0 stroke-2" />
          </span>
          <div className="flex min-w-0 flex-1 items-baseline gap-2 overflow-hidden">
            <span
              data-fork-box-title=""
              className="min-w-0 flex-1 truncate font-medium text-foreground"
            >
              {prompt}
            </span>
          </div>
          <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground tabular-nums">
            <span
              data-fork-question-pill=""
              className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 text-2xs font-medium text-foreground"
            >
              <span
                data-fork-question-dot=""
                aria-hidden
                className="size-1.5 rounded-full bg-primary"
              />
              <T>Waiting for answer</T>
            </span>
            <span>{shortAskedAt}</span>
          </span>
        </div>
      </div>
    </div>
  );
});

function QuestionBoxAnswerHistory({
  answer,
  questions,
  hidden,
  revealRef,
}: {
  readonly answer: UserInputAttachmentAnswerPayload;
  readonly questions: ReturnType<typeof userInputRequestQuestions>;
  readonly hidden: boolean;
  readonly revealRef: ReturnType<typeof findRevealRef>;
}) {
  const { activeThreadEnvironmentId } = use(TimelineRowCtx);
  const { entries } = getQuestionAnswerHistory(answer, questions, useMessages());
  const attachments = Object.values(answer.attachmentsByQuestionId).flat();
  const resources = attachments.map((attachment) => ({
    _tag: "attachment" as const,
    attachmentId: attachment.id,
  }));
  const urls = useAssetUrls(activeThreadEnvironmentId, resources);

  return (
    // Mounted while find is open so a collapsed box's matches exist; `beforematch` does not bubble.
    // Only elements matching ThreadFind's indexed segments carry `data-thread-find-text="true"`.
    <div
      ref={revealRef}
      hidden={hidden}
      data-fork-question-expanded=""
      className="ms-6.5 mt-2 space-y-2.5 border-t border-border/60 pt-2 select-text"
    >
      {entries.map((entry, index) => {
        const storedQuestionText = answer.questionTextById?.[entry.id];
        const fallbackQuestionText = storedQuestionText ? undefined : entry.question;
        const prefix = entries.length > 1 ? `${index + 1}. ` : "";
        return (
          <div key={entry.id} className="space-y-1">
            {storedQuestionText ? (
              <p
                data-fork-question-prompt-text=""
                className="whitespace-pre-wrap text-xs text-muted-foreground"
              >
                {prefix ? <span>{prefix}</span> : null}
                <span data-thread-find-text="true">{storedQuestionText}</span>
              </p>
            ) : fallbackQuestionText ? (
              <p
                data-fork-question-prompt-text=""
                className="whitespace-pre-wrap text-xs text-muted-foreground"
              >
                {prefix}
                {fallbackQuestionText}
              </p>
            ) : null}
            {entry.text ? (
              <p
                data-fork-question-answer-text=""
                data-thread-find-text="true"
                className="ms-2.5 border-s-2 border-border ps-2.5 whitespace-pre-wrap text-sm text-foreground"
              >
                {entry.text}
              </p>
            ) : null}
            {entry.attachments.length > 0 ? (
              <div className="ms-2.5 flex flex-wrap gap-2 pt-0.5" data-thread-find-ignore>
                {entry.attachments.map((attachment) => {
                  const url = urls[attachments.indexOf(attachment)];
                  return (
                    <a
                      key={attachment.id}
                      href={url ?? undefined}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs underline"
                    >
                      {attachment.type === "image" && url ? (
                        <img
                          src={url}
                          alt={attachment.name}
                          className="h-20 max-w-32 rounded object-contain"
                        />
                      ) : (
                        attachment.name
                      )}
                    </a>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
