import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts";
import { forkPolicy } from "@t3tools/shared/fork/policy";

/** The <html> attribute every colour rule in fork.css is gated on (FORK.md, "Stream colours"). */
export const STREAM_COLORS_ATTRIBUTE = "data-fork-colors";

/** Switches fork.css's colour rules on or off by `forkPolicy.streamColors`. */
export function applyStreamColorsGate(
  root: Pick<Element, "toggleAttribute">,
  enabled: boolean = forkPolicy.streamColors,
): void {
  root.toggleAttribute(STREAM_COLORS_ATTRIBUTE, enabled);
}

/**
 * What the provider says an assistant message is, for `data-fork-reply-phase`: "commentary" for a
 * note between tool calls, "final_answer" for the turn's answer. Only some providers say it
 * (Codex both, Claude rarely); without it the reply keeps the theme's colours (13Z-885).
 */
export function forkReplyPhase(
  projected: OrchestrationV2ProjectedTurnItem | undefined,
): "commentary" | "partial_answer" | "final_answer" | undefined {
  return projected?.item.type === "assistant_message" ? projected.item.phase : undefined;
}
