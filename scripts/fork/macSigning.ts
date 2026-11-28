import { forkPolicy } from "@t3tools/shared/fork/policy";
import Plist from "plist";

import type {
  MacPasskeySigningConfiguration,
  MacWebAuthnEntitlements,
} from "../build-desktop-artifact.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** Upstream's passkey setup applies only while cloud sign-in is on; off, Developer ID alone signs. */
export function resolveForkMacPasskeySigning(
  env: Env,
  resolvePasskeySigning: (env: Env) => MacPasskeySigningConfiguration,
  cloudSignIn: boolean = forkPolicy.cloudSignIn,
): MacPasskeySigningConfiguration | undefined {
  return cloudSignIn ? resolvePasskeySigning(env) : undefined;
}

// Restricted entitlements: macOS kills a Developer ID app at launch that claims one
// without an embedded provisioning profile allowing it.
const PROFILE_ENTITLEMENT =
  /^(?:com\.apple\.application-identifier$|com\.apple\.developer\.|keychain-access-groups$|com\.apple\.security\.application-groups$)/u;

/**
 * Upstream's signed entitlements minus every one that needs a provisioning profile. When upstream
 * adds an entitlement, the test that pins the exact list fails on the nightly merge, and a person
 * decides whether a Developer ID build may keep it.
 */
export function renderMacDeveloperIdEntitlements(
  renderPasskeyEntitlements: (
    configuration: MacPasskeySigningConfiguration,
    webAuthn: MacWebAuthnEntitlements,
  ) => string,
): string {
  const rendered = renderPasskeyEntitlements(
    { appId: "", teamId: "", rpDomains: [], provisioningProfilePath: "" },
    { touchIdKeychainAccessGroup: undefined, browserPasskeys: false },
  );
  const entitlements = Plist.parse(rendered);
  return Plist.build(
    Object.fromEntries(
      Object.entries(entitlements).filter(([key]) => !PROFILE_ENTITLEMENT.test(key)),
    ),
  );
}
