import { useAtomValue } from "@effect/atom-react";
import { DEFAULT_T13Z_TIMESTAMP_PATTERN } from "@t3tools/contracts/settings";
import * as Atom from "effect/reactivity/Atom";

import { primaryServerSettingsAtom } from "../state/server";
import { parseTimestampDate } from "../timestampFormat";
import { type DatePattern, formatDatePattern, parseDatePattern } from "./datePattern";

const threadPatternAtom = Atom.make(
  (get) => get(primaryServerSettingsAtom).t13zThreadTimestampPattern,
).pipe(Atom.withLabel("fork:thread-timestamp-pattern"));
const detailsPatternAtom = Atom.make(
  (get) => get(primaryServerSettingsAtom).t13zDetailsTimestampPattern,
).pipe(Atom.withLabel("fork:details-timestamp-pattern"));

/** The pattern for times in the thread (t13z settings page). */
export const useForkThreadTimestampPattern = () => useAtomValue(threadPatternAtom);
/** The pattern for the Thread details panel's times (t13z settings page). */
export const useForkDetailsTimestampPattern = () => useAtomValue(detailsPatternAtom);

const parsed = new Map<string, DatePattern>();
const DEFAULT_PATTERN = parseDatePattern(DEFAULT_T13Z_TIMESTAMP_PATTERN) as DatePattern;

/** The owner's time and date under a reply, in `pattern`; the default pattern when it is invalid. */
export function formatForkMessageTimestamp(isoDate: string, pattern: string): string {
  const date = parseTimestampDate(isoDate);
  if (!date) return "";
  let compiled = parsed.get(pattern);
  if (!compiled) {
    const result = parseDatePattern(pattern);
    compiled = "error" in result ? DEFAULT_PATTERN : result;
    parsed.set(pattern, compiled);
  }
  return formatDatePattern(compiled, date);
}
