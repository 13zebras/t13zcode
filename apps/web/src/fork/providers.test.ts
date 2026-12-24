import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import { describe, expect, it } from "vite-plus/test";

import {
  forkHiddenProviderNotice,
  forkShowsProvider,
  forkShowsProviderSettings,
  forkSourceControlDefinitions,
} from "./providers";

const cursor = ProviderDriverKind.make("cursor");
const codex = ProviderDriverKind.make("codex");
const entries = [
  { instanceId: "cursor", driverKind: cursor },
  { instanceId: "codex", driverKind: codex },
];

describe("forkShowsProvider", () => {
  it("hides the providers the fork turns off", () => {
    expect(forkShowsProvider("codex")).toBe(true);
    expect(forkShowsProvider("cursor")).toBe(false);
    expect(forkShowsProvider("grok")).toBe(false);
  });
});

describe("forkHiddenProviderNotice", () => {
  it("tells a thread on a hidden provider that the fork turned it off", () => {
    expect(forkHiddenProviderNotice(entries, "cursor")).toBe(
      "t13z Code has the Grok Build provider turned off.",
    );
    expect(forkHiddenProviderNotice(entries, "codex")).toBeNull();
    expect(forkHiddenProviderNotice(entries, "missing")).toBeNull();
  });
});

describe("forkShowsProviderSettings", () => {
  it("lists a hidden provider only when a thread opens settings at one of its instances", () => {
    const instances = { work: { driver: "cursor" } };
    expect(forkShowsProviderSettings(cursor, instances, undefined)).toBe(false);
    expect(forkShowsProviderSettings(cursor, instances, "work")).toBe(true);
    expect(forkShowsProviderSettings(cursor, instances, "cursor")).toBe(true);
    expect(forkShowsProviderSettings(cursor, instances, "codex")).toBe(false);
    expect(forkShowsProviderSettings(codex, instances, undefined)).toBe(true);
  });
});

describe("forkSourceControlDefinitions", () => {
  it("keeps only GitHub and GitLab, so other hosts' names find nothing in the palette", () => {
    expect(forkSourceControlDefinitions.map((definition) => definition.kind)).toEqual([
      "github",
      "gitlab",
    ]);
  });
});
