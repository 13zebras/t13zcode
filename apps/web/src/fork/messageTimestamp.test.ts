import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { formatForkMessageTimestamp } from "./messageTimestamp";

const at = (y: number, mo: number, d: number, h: number, mi: number) =>
  new Date(y, mo, d, h, mi).toISOString();

describe("formatForkMessageTimestamp", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("writes the owner's 12-hour form", () => {
    expect(formatForkMessageTimestamp(at(2026, 11, 3, 1, 42), "12-hour")).toBe(
      "1:42am 03 December 2026",
    );
    expect(formatForkMessageTimestamp(at(2026, 11, 3, 0, 5), "12-hour")).toBe(
      "12:05am 03 December 2026",
    );
    expect(formatForkMessageTimestamp(at(2026, 11, 13, 12, 0), "12-hour")).toBe(
      "12:00pm 13 December 2026",
    );
  });

  it("uses a 24-hour clock when asked", () => {
    expect(formatForkMessageTimestamp(at(2026, 0, 9, 13, 7), "24-hour")).toBe(
      "13:07 09 January 2026",
    );
  });

  it("shortens the month and drops the current year when asked", () => {
    vi.setSystemTime(new Date(2026, 11, 20));
    expect(formatForkMessageTimestamp(at(2026, 11, 3, 1, 42), "12-hour", "short")).toBe(
      "1:42am 03 Dec",
    );
    expect(formatForkMessageTimestamp(at(2020, 11, 3, 1, 42), "12-hour", "short")).toBe(
      "1:42am 03 Dec 2020",
    );
  });

  it("is empty for a bad date", () => {
    expect(formatForkMessageTimestamp("not a date", "12-hour")).toBe("");
  });
});
