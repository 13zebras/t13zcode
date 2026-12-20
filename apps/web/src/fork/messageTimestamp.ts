import type { TimestampFormat } from "@t3tools/contracts/settings";

import { parseTimestampDate, resolveHour12 } from "../timestampFormat";

const monthFormatters = {
  long: new Intl.DateTimeFormat("en-GB", { month: "long" }),
  short: new Intl.DateTimeFormat("en-GB", { month: "short" }),
};

/** The owner's time and date under a reply: `1:42am 03 December 2026`, or `13:42 …` in 24-hour. `short` shortens the month and drops this year. */
export function formatForkMessageTimestamp(
  isoDate: string,
  timestampFormat: TimestampFormat,
  month: keyof typeof monthFormatters = "long",
): string {
  const date = parseTimestampDate(isoDate);
  if (!date) return "";
  const hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const time = resolveHour12(timestampFormat)
    ? `${hours % 12 || 12}:${minutes}${hours < 12 ? "am" : "pm"}`
    : `${String(hours).padStart(2, "0")}:${minutes}`;
  const day = String(date.getDate()).padStart(2, "0");
  const year = date.getFullYear();
  const dayAndMonth = `${time} ${day} ${monthFormatters[month].format(date)}`;
  return month === "short" && year === new Date().getFullYear()
    ? dayAndMonth
    : `${dayAndMonth} ${year}`;
}
