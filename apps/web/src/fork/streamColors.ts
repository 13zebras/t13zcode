import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts/orchestrationV2";
import { forkPolicy } from "@t3tools/shared/fork/policy";

/** The <html> attribute every colour rule in fork.css is gated on (fork/FORK.md, "Stream colours"). */
export const STREAM_COLORS_ATTRIBUTE = "data-fork-colors";

/** Switches fork.css's colour rules on or off by `forkPolicy.streamColors`. */
export function applyStreamColorsGate(
  root: Pick<Element, "toggleAttribute">,
  enabled: boolean = forkPolicy.streamColors,
): void {
  root.toggleAttribute(STREAM_COLORS_ATTRIBUTE, enabled);
}

/** Where an entry of a settled, folded turn sits: under "Worked for …" (a note) or not (the answer). */
export type ForkFoldPhase = "commentary" | "final_answer";

/**
 * Every entry of the given turn folds (MessagesTimeline.logic.ts, deriveTurnFolds), as a note when
 * the fold hides it and as the turn's answer when it does not. Built once per derivation.
 */
export function forkFoldPhases(
  folds: Iterable<{
    readonly hiddenEntryIds: ReadonlySet<string>;
    readonly entryIds: ReadonlySet<string>;
  }>,
): ReadonlyMap<string, ForkFoldPhase> {
  const phases = new Map<string, ForkFoldPhase>();
  for (const fold of folds) {
    for (const id of fold.entryIds) {
      phases.set(id, fold.hiddenEntryIds.has(id) ? "commentary" : "final_answer");
    }
  }
  return phases;
}

/**
 * What an assistant message is, for `data-fork-reply-phase` (13Z-885): "commentary" for a note
 * between tool calls, "final_answer" for the turn's answer. The provider's own phase wins (Codex
 * sends both); otherwise the turn's fold decides. A message in a turn without a fold (running,
 * interrupted, zen) gets none and keeps the theme's colours.
 */
export function forkReplyPhase(
  projected: OrchestrationV2ProjectedTurnItem | undefined,
  foldPhase?: ForkFoldPhase,
): "commentary" | "partial_answer" | "final_answer" | undefined {
  return (
    (projected?.item.type === "assistant_message" ? projected.item.phase : undefined) ?? foldPhase
  );
}
