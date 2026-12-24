/**
 * access - who may pair and sign in while the fork's switches keep clients on this Mac. Stored
 * sessions and links are kept; these checks refuse them when they are used. The server listens
 * on loopback only, so this is the second line of defence.
 *
 * @module access
 */
import { forkIdentity } from "@t3tools/shared/fork/identity";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import { isLocalLoopbackHost } from "@t3tools/shared/hostClassification";
import type { ManagedPolicyDocument } from "@t3tools/contracts/managedPolicy";

import { base64UrlDecodeUtf8 } from "../auth/utils.ts";
import * as ManagedLimits from "../policy/managedLimits.ts";
import { forkKeepsConnectOff } from "./connectSecrets.ts";

export const FORK_THIS_MAC_ONLY = `${forkIdentity.appName} accepts clients on this Mac only.`;

/** An unknown address passes, as upstream's startup check lets it; a known one must be loopback. */
export const forkAllowsClientAddress = (ipAddress: string | undefined) =>
  forkPolicy.networkAccess || ipAddress === undefined || isLocalLoopbackHost(ipAddress);

/** Whether a stored session may sign in. Upstream would revoke the others at start. */
export const forkAllowsSession = (session: {
  readonly ipAddress: string | undefined;
  readonly viaConnect: boolean;
}) => !(session.viaConnect && forkKeepsConnectOff) && forkAllowsClientAddress(session.ipAddress);

/** Whether any stored session can be one the fork refuses. */
export const forkRefusesSomeSessions = !forkPolicy.networkAccess || forkKeepsConnectOff;

/** The session id a session token names. Unverified: the store checks the signature on use. */
export const claimedSessionId = (token: string): string | undefined => {
  try {
    const claims: unknown = JSON.parse(base64UrlDecodeUtf8(token.split(".")[0] ?? ""));
    return typeof claims === "object" && claims !== null && "sid" in claims
      ? typeof claims.sid === "string"
        ? claims.sid
        : undefined
      : undefined;
  } catch {
    return undefined;
  }
};

const isLoopbackUrl = (url: string) => {
  try {
    return isLocalLoopbackHost(new URL(url).hostname);
  } catch {
    return false;
  }
};

/**
 * A plain pairing link opened at a loopback URL pairs a browser on this Mac, so the fork allows
 * it where only its own switch refuses remote clients. A managed-policy file still decides.
 */
export const forkAllowsLocalPairingLink = (
  policy: { readonly document: ManagedPolicyDocument | undefined },
  link: { readonly baseUrl: string | undefined; readonly plain: boolean },
) =>
  !forkPolicy.networkAccess &&
  ManagedLimits.policyAllowsRemoteClients(policy) &&
  link.plain &&
  link.baseUrl !== undefined &&
  isLoopbackUrl(link.baseUrl);
