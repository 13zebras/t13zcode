// oxlint-disable effecttsgo/global-date -- Tests the plain-Node build script, which takes a Date.
import { describe, expect, it } from "@effect/vitest";

import { nextRunNumber } from "./nightlyBuild.ts";

const at = (iso: string) => new Date(iso);

describe("nextRunNumber", () => {
  it("is at least the minute of the UTC day", () => {
    expect(
      nextRunNumber(["v0.1.14-nightly.20261129.900", "update-feed"], at("2026-11-30T00:00:30Z")),
    ).toBe(1);
    expect(nextRunNumber([], at("2026-11-30T09:20:00Z"))).toBe(561);
  });

  it("follows the highest number already used that day, whoever built it", () => {
    const tags = [
      "v0.1.14-nightly.20261130.2",
      "v0.1.14-nightly.20261130.600",
      "v0.1.14-nightly.20261129.900",
      "update-feed",
    ];
    expect(nextRunNumber(tags, at("2026-11-30T09:20:00Z"))).toBe(601);
  });
});
