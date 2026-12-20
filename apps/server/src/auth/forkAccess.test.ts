import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import { FORK_THIS_MAC_ONLY } from "../fork/access.ts";
import { forkKeepsConnectOff } from "../fork/connectSecrets.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as EnvironmentAuth from "./EnvironmentAuth.ts";
import * as PairingGrantStore from "./PairingGrantStore.ts";
import * as ServerSecretStore from "./ServerSecretStore.ts";
import * as SessionStore from "./SessionStore.ts";

const layerConfig = ServerConfig.layerTest(process.cwd(), { prefix: "t3-fork-access-test-" });

const layerEnvironmentAuth = EnvironmentAuth.layer.pipe(
  Layer.provide(ManagedPolicy.layerTest()),
  Layer.provideMerge(ServerSecretStore.layer),
  Layer.provideMerge(SqlitePersistence.layerMemory),
  Layer.provide(ServerEnvironment.layerIdentity),
  Layer.provide(layerConfig),
);

// A restart runs the service's start-up again over the same stores.
const restart = EnvironmentAuth.make.pipe(
  Effect.provide(Layer.merge(ManagedPolicy.layerTest(), layerConfig)),
);

const bearer = (
  token: string,
): Parameters<EnvironmentAuth.EnvironmentAuth["Service"]["authenticateHttpRequest"]>[0] =>
  ({ cookies: {}, headers: { authorization: `Bearer ${token}` } }) as unknown as Parameters<
    EnvironmentAuth.EnvironmentAuth["Service"]["authenticateHttpRequest"]
  >[0];

const onThisMac = { deviceType: "desktop" as const, ipAddress: "127.0.0.1" };
const onThePhone = { deviceType: "mobile" as const, ipAddress: "192.168.1.20" };

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))("fork access", (it) => {
  it.effect("pairs a browser on this Mac through a loopback link and keeps it on restart", () =>
    Effect.gen(function* () {
      const auth = yield* EnvironmentAuth.EnvironmentAuth;
      const sessions = yield* SessionStore.SessionStore;
      const link = yield* auth.createPairingLink({
        subject: "one-time-token",
        baseUrl: "http://127.0.0.1:3773",
      });
      const paired = yield* auth.createBrowserSession(link.credential, onThisMac);

      const restarted = yield* restart;
      const session = yield* restarted.authenticateHttpRequest(bearer(paired.sessionToken));

      assert.equal(session.subject, "one-time-token");
      assert.include(
        (yield* sessions.listActive()).map((active) => active.sessionId),
        session.sessionId,
      );
    }).pipe(Effect.provide(layerEnvironmentAuth)),
  );

  it.effect("refuses links for another device or app while network access is off", () =>
    Effect.gen(function* () {
      const auth = yield* EnvironmentAuth.EnvironmentAuth;
      const created = (exit: { readonly _tag: string }) => exit._tag === "Success";
      const loopback = { baseUrl: "http://localhost:3773" };

      const lan = yield* auth
        .createPairingLink({ subject: "one-time-token", baseUrl: "http://192.168.1.5:3773" })
        .pipe(Effect.exit);
      const unknownUrl = yield* auth
        .createPairingLink({ subject: "one-time-token" })
        .pipe(Effect.exit);
      const approvalCode = yield* auth
        .issuePairingCredential({ access: "auto" }, undefined, undefined, loopback)
        .pipe(Effect.exit);
      const peerLink = yield* auth
        .issuePairingCredential(
          { access: "auto", purpose: "peer-link" },
          undefined,
          undefined,
          loopback,
        )
        .pipe(Effect.exit);
      const local = yield* auth
        .issuePairingCredential(undefined, undefined, undefined, loopback)
        .pipe(Effect.exit);

      assert.equal(created(lan), forkPolicy.networkAccess);
      assert.equal(created(unknownUrl), forkPolicy.networkAccess);
      assert.equal(created(approvalCode), forkPolicy.networkAccess);
      assert.equal(created(peerLink), forkPolicy.networkAccess);
      assert.isTrue(created(local));
    }).pipe(Effect.provide(layerEnvironmentAuth)),
  );

  it.effect("keeps stored remote clients through a restart and refuses them when used", () =>
    Effect.gen(function* () {
      const sessions = yield* SessionStore.SessionStore;
      const pairingLinks = yield* PairingGrantStore.PairingGrantStore;
      const phone = yield* sessions.issue({ subject: "one-time-token", client: onThePhone });
      const connect = yield* sessions.issue({ subject: "cloud-connect", client: onThisMac });
      const browser = yield* sessions.issue({ subject: "one-time-token", client: onThisMac });
      const link = yield* pairingLinks.issueOneTimeToken({ subject: "one-time-token" });
      const approval = yield* pairingLinks.issueOneTimeToken({
        subject: "mcp-approval:auto",
        mcpApproval: "auto",
      });

      const restarted = yield* restart;
      const refusal = (token: string) =>
        restarted.authenticateHttpRequest(bearer(token)).pipe(
          Effect.flip,
          Effect.map((error) => ("diagnostic" in error ? error.diagnostic : undefined)),
          Effect.orElseSucceed(() => "accepted"),
        );

      const stored = (yield* sessions.listActive()).map((session) => session.sessionId);
      assert.includeMembers(stored, [phone.sessionId, connect.sessionId, browser.sessionId]);
      assert.includeMembers(
        (yield* pairingLinks.listActive()).map((active) => active.id),
        [link.id, approval.id],
      );
      assert.equal(
        yield* refusal(phone.token),
        forkPolicy.networkAccess ? "accepted" : FORK_THIS_MAC_ONLY,
      );
      assert.equal(
        yield* refusal(connect.token),
        forkKeepsConnectOff ? FORK_THIS_MAC_ONLY : "accepted",
      );
      yield* restarted.authenticateHttpRequest(bearer(browser.token));

      // A phone presenting a stored link is refused before the link is spent.
      const phoneExit = yield* restarted
        .createBrowserSession(link.credential, onThePhone)
        .pipe(Effect.exit);
      assert.equal(phoneExit._tag === "Success", forkPolicy.networkAccess);
      if (!forkPolicy.networkAccess) {
        assert.include(
          (yield* pairingLinks.listActive()).map((active) => active.id),
          link.id,
        );
      }
    }).pipe(Effect.provide(layerEnvironmentAuth)),
  );

  it.effect("renews a session on this Mac and leaves a refused session's expiry alone", () =>
    Effect.gen(function* () {
      const auth = yield* EnvironmentAuth.EnvironmentAuth;
      const sessions = yield* SessionStore.SessionStore;
      const renewable = (client: typeof onThisMac | typeof onThePhone) =>
        sessions.issue({
          subject: "one-time-token",
          client,
          proofKeyThumbprint: "fork-test-thumbprint",
          ttl: Duration.minutes(5),
          renewalWindow: Duration.days(1),
        });
      const expiryOf = (sessionId: string) =>
        sessions
          .listActive()
          .pipe(
            Effect.map(
              (active) => active.find((session) => session.sessionId === sessionId)?.expiresAt,
            ),
          );
      const phone = yield* renewable(onThePhone);
      const browser = yield* renewable(onThisMac);
      const phoneExpiry = yield* expiryOf(phone.sessionId);

      const phoneExit = yield* auth
        .renewAccessToken(phone.token, "fork-test-thumbprint", Effect.void)
        .pipe(Effect.exit);
      yield* auth.renewAccessToken(browser.token, "fork-test-thumbprint", Effect.void);

      assert.equal(phoneExit._tag === "Success", forkPolicy.networkAccess);
      if (!forkPolicy.networkAccess) {
        assert.deepEqual(yield* expiryOf(phone.sessionId), phoneExpiry);
      }
    }).pipe(Effect.provide(layerEnvironmentAuth)),
  );
});
