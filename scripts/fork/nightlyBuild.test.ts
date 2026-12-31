// oxlint-disable effecttsgo/global-date -- Tests the plain-Node build script, which takes a Date.
import { describe, expect, it } from "@effect/vitest";

import { nextRunNumber, notaryHistoryArgs, resolveNotaryKeychain } from "./nightlyBuild.ts";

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

describe("resolveNotaryKeychain", () => {
  const keychain = "/Users/tom/Library/Keychains/login.keychain-db";

  it("prefers the file-based login keychain when the profile is stored there", () => {
    const calls: Array<ReadonlyArray<string>> = [];
    const resolved = resolveNotaryKeychain(
      (args) => {
        calls.push(args);
        return { status: 0, stdout: "ok", stderr: "" };
      },
      { profile: "t13zcode-notary", keychain, retryWaitsMs: [] },
    );
    expect(resolved).toBe(keychain);
    expect(calls).toEqual([notaryHistoryArgs("t13zcode-notary", keychain)]);
  });

  it("falls back to the default keychain when the profile is not yet in login.keychain-db", () => {
    const calls: Array<ReadonlyArray<string>> = [];
    const resolved = resolveNotaryKeychain(
      (args) => {
        calls.push(args);
        return args.includes("--keychain")
          ? {
              status: 69,
              stdout: "",
              stderr: "Error: No Keychain password item found for profile: t13zcode-notary",
            }
          : { status: 0, stdout: "ok", stderr: "" };
      },
      { profile: "t13zcode-notary", keychain, retryWaitsMs: [] },
    );
    expect(resolved).toBeUndefined();
    expect(calls).toEqual([
      notaryHistoryArgs("t13zcode-notary", keychain),
      notaryHistoryArgs("t13zcode-notary"),
    ]);
  });

  it("retries transient login keychain failures without falling back and names --keychain on exhaustion", () => {
    const sleeps: Array<number> = [];
    expect(() =>
      resolveNotaryKeychain(() => ({ status: 1, stdout: "", stderr: "network timeout" }), {
        profile: "t13zcode-notary",
        keychain,
        retryWaitsMs: [60_000],
        sleep: (ms) => sleeps.push(ms),
        log: () => {},
      }),
    ).toThrow(/--keychain \/Users\/tom\/Library\/Keychains\/login\.keychain-db/);
    expect(sleeps).toEqual([60_000]);
  });
});
