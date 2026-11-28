import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { forkIdentity } from "@t3tools/shared/fork/identity";
import * as Effect from "effect/Effect";
import Plist from "plist";

import {
  createBuildConfig,
  InvalidAppleTeamIdError,
  renderMacPasskeyEntitlements,
  resolveMacPasskeySigningConfiguration,
} from "../build-desktop-artifact.ts";
import { renderMacDeveloperIdEntitlements, resolveForkMacPasskeySigning } from "./macSigning.ts";

const PASSKEY_ENV = {
  T3CODE_APPLE_TEAM_ID: "ABC1234567",
  T3CODE_MACOS_PROVISIONING_PROFILE: "/tmp/t3code.provisionprofile",
  T3CODE_CLERK_PASSKEY_RP_DOMAINS: "clerk.example.com",
};
const DEVELOPER_ID_ENV = {
  CSC_LINK: "/tmp/developer-id.p12",
  CSC_KEY_PASSWORD: "password",
  APPLE_API_KEY: "/tmp/AuthKey.p8",
  APPLE_API_KEY_ID: "KEYID12345",
  APPLE_API_ISSUER: "issuer",
};

it.layer(NodeServices.layer)("fork macOS signing", (it) => {
  it("needs no passkey settings while cloud sign-in is off, and upstream's while it is on", () => {
    assert.isUndefined(
      resolveForkMacPasskeySigning(DEVELOPER_ID_ENV, resolveMacPasskeySigningConfiguration),
    );
    assert.isUndefined(
      resolveForkMacPasskeySigning(DEVELOPER_ID_ENV, resolveMacPasskeySigningConfiguration, false),
    );

    assert.throws(
      () =>
        resolveForkMacPasskeySigning(DEVELOPER_ID_ENV, resolveMacPasskeySigningConfiguration, true),
      InvalidAppleTeamIdError,
    );
    assert.deepStrictEqual(
      resolveForkMacPasskeySigning(PASSKEY_ENV, resolveMacPasskeySigningConfiguration, true),
      resolveMacPasskeySigningConfiguration(PASSKEY_ENV),
    );
  });

  it("keeps upstream's entitlements except those that need a provisioning profile", () => {
    const passkeyEntitlements = Plist.parse(
      renderMacPasskeyEntitlements(resolveMacPasskeySigningConfiguration(PASSKEY_ENV), {
        touchIdKeychainAccessGroup: `ABC1234567.${forkIdentity.bundleId}.webauthn`,
        browserPasskeys: true,
      }),
    );
    const developerIdEntitlements = Plist.parse(
      renderMacDeveloperIdEntitlements(renderMacPasskeyEntitlements),
    );

    assert.deepStrictEqual(developerIdEntitlements, {
      "com.apple.security.cs.allow-jit": true,
      "com.apple.security.cs.allow-unsigned-executable-memory": true,
      "com.apple.security.cs.disable-library-validation": true,
      "com.apple.security.automation.apple-events": true,
      "com.apple.security.device.camera": true,
      "com.apple.security.device.audio-input": true,
    });
    assert.deepStrictEqual(
      Plist.parse(
        renderMacDeveloperIdEntitlements(() =>
          Plist.build({
            "com.apple.security.application-groups": ["ABC1234567.group"],
            "com.apple.security.cs.allow-jit": true,
          }),
        ),
      ),
      { "com.apple.security.cs.allow-jit": true },
    );
    const developerIdKeys = new Set(Object.keys(developerIdEntitlements));
    assert.deepStrictEqual(
      Object.keys(passkeyEntitlements)
        .filter((key) => !developerIdKeys.has(key))
        .toSorted(),
      [
        "com.apple.application-identifier",
        "com.apple.developer.associated-domains",
        "com.apple.developer.team-identifier",
        "com.apple.developer.web-browser.public-key-credential",
        "keychain-access-groups",
      ],
    );
  });

  it.effect("signs with entitlements and embeds a provisioning profile only when given one", () =>
    Effect.gen(function* () {
      const macConfig = (provisioningProfilePath: string | undefined) =>
        createBuildConfig("mac", "dmg", "0.0.33", true, false, undefined, {
          entitlementsPath: "/stage/entitlements.mac.plist",
          provisioningProfilePath,
        }).pipe(Effect.map((config) => config.mac as Record<string, unknown>));

      const developerId = yield* macConfig(undefined);
      assert.equal(developerId.entitlements, "/stage/entitlements.mac.plist");
      assert.match(String(developerId.sign), /scripts\/sign-macos\.ts$/u);
      assert.notProperty(developerId, "provisioningProfile");

      const passkeys = yield* macConfig("/tmp/t3code.provisionprofile");
      assert.equal(passkeys.provisioningProfile, "/tmp/t3code.provisionprofile");
    }),
  );
});
