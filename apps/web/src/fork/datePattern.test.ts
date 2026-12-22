import { describe, expect, it } from "vite-plus/test";

import { DATE_PATTERN_SYMBOLS, formatDatePattern, parseDatePattern } from "./datePattern";

const format = (pattern: string, date: Date) => {
  const parsed = parseDatePattern(pattern);
  if ("error" in parsed) throw new Error(parsed.error);
  return formatDatePattern(parsed, date);
};

describe("date patterns", () => {
  const date = new Date(2026, 1, 3, 9, 5, 7, 45);

  it("writes the default and the owner's long form", () => {
    expect(format("HH:mm:ss yyyy-MM-dd", new Date(2026, 11, 21, 22, 20, 30))).toBe(
      "22:20:30 2026-12-21",
    );
    expect(format("HH:mm:ss dd MMMM yyyy", date)).toBe("09:05:07 03 February 2026");
  });

  it("matches every example in the key", () => {
    const key = new Date(2026, 1, 3, 21, 5, 7, 45);
    for (const [symbol, example] of DATE_PATTERN_SYMBOLS) {
      expect(format(symbol, key)).toBe(example);
    }
    expect(format("h:mm a", new Date(2026, 1, 3, 0, 5))).toBe("12:05 AM");
    expect(format("h a", new Date(2026, 1, 3, 13))).toBe("1 PM");
  });

  it("copies quoted text and punctuation", () => {
    expect(format("d MMM 'at' HH:mm, ''yy", date)).toBe("3 Feb at 09:05, '26");
  });

  it("refuses unknown letters and an open quote", () => {
    expect(parseDatePattern("HH at mm")).toEqual({ error: "unknownLetter", letter: "t" });
    expect(parseDatePattern("HH 'at")).toEqual({ error: "unclosedQuote" });
  });
});
