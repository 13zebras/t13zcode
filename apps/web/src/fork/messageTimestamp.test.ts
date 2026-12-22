import { DEFAULT_T13Z_TIMESTAMP_PATTERN } from "@t3tools/contracts/settings";
import { describe, expect, it } from "vite-plus/test";

import { formatForkMessageTimestamp } from "./messageTimestamp";

const at = new Date(2026, 11, 21, 22, 20, 30).toISOString();

describe("formatForkMessageTimestamp", () => {
  it("writes the pattern, the default when the pattern is invalid", () => {
    expect(formatForkMessageTimestamp(at, DEFAULT_T13Z_TIMESTAMP_PATTERN)).toBe(
      "22:20:30 2026-12-21",
    );
    expect(formatForkMessageTimestamp(at, "h:mm a dd MMM")).toBe("10:20 PM 21 Dec");
    expect(formatForkMessageTimestamp(at, "HH at mm")).toBe("22:20:30 2026-12-21");
  });

  it("is empty for a bad date", () => {
    expect(formatForkMessageTimestamp("not a date", DEFAULT_T13Z_TIMESTAMP_PATTERN)).toBe("");
  });
});
