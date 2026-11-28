import { describe, expect, it } from "vite-plus/test";

import { forkIdentity } from "@t3tools/shared/fork/identity";
import { forkPolicy } from "@t3tools/shared/fork/policy";

describe("fork scaffolds", () => {
  it("resolve through the package's subpath exports", () => {
    expect(forkIdentity.appName).toBe("T13Z Code");
    expect(forkIdentity.linkScheme).not.toContain(":");
    expect(forkPolicy.importLegacyProfiles).toBe(false);
  });

  it("keep every identity value apart from upstream's", () => {
    const upstream = ["com.t3tools.t3code", ".t3", "t3code-v2", "t3code-dev", "t3code", "T3Code"];
    for (const value of Object.values(forkIdentity)) {
      expect(upstream).not.toContain(value);
    }
    expect(forkIdentity.devLinkScheme).not.toBe(forkIdentity.linkScheme);
    expect(forkIdentity.devUserDataDirName).not.toBe(forkIdentity.userDataDirName);
  });
});
