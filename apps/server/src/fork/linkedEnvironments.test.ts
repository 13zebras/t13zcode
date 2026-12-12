import { afterEach, describe, expect, it } from "vite-plus/test";
import { forkPolicy } from "@t3tools/shared/fork/policy";

import { forkLinksDenial } from "./linkedEnvironments.ts";

const shipped = { ...forkPolicy };
afterEach(() => {
  Object.assign(forkPolicy, shipped);
});

describe("forkLinksDenial", () => {
  it("refuses links only while remoteEnvironments is off", () => {
    Object.assign(forkPolicy, { remoteEnvironments: false });
    expect(forkLinksDenial()).toContain("Linked environments are off");
    Object.assign(forkPolicy, { remoteEnvironments: true });
    expect(forkLinksDenial()).toBeUndefined();
  });
});
