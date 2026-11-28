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
