import type { TimestampFormat } from "@t3tools/contracts/settings";

import { parseTimestampDate, resolveHour12 } from "../timestampFormat";

const monthFormatter = new Intl.DateTimeFormat("en-GB", { month: "long" });

/** The owner's time and date under a reply: `1:42am 03 December 2026`, or `13:42 …` in 24-hour. */
export function formatForkMessageTimestamp(
  isoDate: string,
  timestampFormat: TimestampFormat,
): string {
  const date = parseTimestampDate(isoDate);
  if (!date) return "";
  const hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const time = resolveHour12(timestampFormat)
    ? `${hours % 12 || 12}:${minutes}${hours < 12 ? "am" : "pm"}`
    : `${String(hours).padStart(2, "0")}:${minutes}`;
  const day = String(date.getDate()).padStart(2, "0");
  return `${time} ${day} ${monthFormatter.format(date)} ${date.getFullYear()}`;
}
