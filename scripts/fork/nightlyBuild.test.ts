import { describe, expect, it } from "@effect/vitest";

import { nextRunNumber } from "./nightlyBuild.ts";

describe("nextRunNumber", () => {
  it("starts a new day at 1", () => {
    expect(nextRunNumber(["v0.1.14-nightly.20261129.12", "update-feed"], "20261130")).toBe(1);
  });

  it("follows the highest number already used that day, whoever built it", () => {
    const tags = [
      "v0.1.14-nightly.20261130.2",
      "v0.1.14-nightly.20261130.15",
      "v0.1.14-nightly.20261129.40",
      "update-feed",
    ];
    expect(nextRunNumber(tags, "20261130")).toBe(16);
  });
});
