import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { forkIdentity } from "@t3tools/shared/fork/identity";
import * as Effect from "effect/Effect";

import { createBuildConfig } from "../build-desktop-artifact.ts";

it.layer(NodeServices.layer)("fork desktop identity", (it) => {
  it.effect.each(["0.0.33", "0.0.43-nightly.20260929.2428"])(
    "packages %s as one T13Z Code app with its own bundle id and link schemes",
    (version) =>
      Effect.gen(function* () {
        const config = yield* createBuildConfig(
          "mac",
          "dmg",
          version,
          false,
          false,
          undefined,
          undefined,
        );

        assert.equal(config.appId, forkIdentity.bundleId);
        assert.equal(config.productName, forkIdentity.appName);
        const schemes = (
          config.mac as { protocols: ReadonlyArray<{ schemes: ReadonlyArray<string> }> }
        ).protocols.flatMap((protocol) => protocol.schemes);
        assert.includeMembers(schemes, [forkIdentity.linkScheme, forkIdentity.devLinkScheme]);
        assert.notInclude(schemes, "t3code");
        assert.notInclude(schemes, "t3code-dev");
      }),
  );
});
