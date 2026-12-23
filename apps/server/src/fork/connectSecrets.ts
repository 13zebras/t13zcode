/**
 * connectSecrets - keeps a copied profile's T3 Connect link stored but unread while the fork's
 * switches turn Connect off, so nothing is sent with it and nothing is unlinked.
 *
 * @module connectSecrets
 */
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Effect from "effect/Effect";

import type * as ServerSecretStore from "../auth/ServerSecretStore.ts";

/** Whether the fork's own switches, not a managed-policy file, turn T3 Connect off. */
export const forkKeepsConnectOff = !forkPolicy.cloudSignIn || !forkPolicy.networkAccess;

// The stored link and sign-in, as in `cloud/config.ts`, `CliState.ts` and `CliTokenManager.ts`.
// The environment key pair and replay markers stay readable, so nothing regenerates over them.
const CONNECT_LINK_SECRETS = new Set([
  "cloud-linked-user-id",
  "cloud-relay-url",
  "cloud-relay-issuer",
  "cloud-relay-environment-credential",
  "cloud-publish-agent-activity",
  "cloud-agent-activity-pending-removals",
  "cloud-hold-webhooks-while-offline",
  "cloud-mint-ed25519-public-key",
  "cloud-mint-key-manifest",
  "cloud-endpoint-runtime-config",
  "cloud-endpoint-confirmed-origin",
  "cloud-link-revoked",
  "cloud-host-request",
  "cloud-cli-desired-link",
  "cloud-cli-oauth-token",
]);
const isConnectSecret = (name: string) => CONNECT_LINK_SECRETS.has(name);

/** Reads of the stored T3 Connect link find nothing while the fork keeps Connect off; writes go through. */
export const withoutForkConnectSecrets = (
  store: ServerSecretStore.ServerSecretStore["Service"],
): ServerSecretStore.ServerSecretStore["Service"] =>
  forkKeepsConnectOff
    ? {
        ...store,
        get: (name) => (isConnectSecret(name) ? Effect.succeedNone : store.get(name)),
      }
    : store;
