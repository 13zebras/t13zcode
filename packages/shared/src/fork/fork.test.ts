import { describe, expect, it } from "vite-plus/test";

import { forkIdentity } from "@t3tools/shared/fork/identity";
import { forkPolicy } from "@t3tools/shared/fork/policy";

describe("fork scaffolds", () => {
  it("resolve through the package's subpath exports", () => {
    expect(forkIdentity.appName).toBe("T13Z Code");
    expect(forkIdentity.linkScheme).not.toContain(":");
    expect(Object.values(forkPolicy).every((value) => typeof value === "boolean")).toBe(true);
  });
});
