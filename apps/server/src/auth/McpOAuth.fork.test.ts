import { afterEach, vi } from "vite-plus/test";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { MCP_PEER_LINK_SOFTWARE_ID } from "@t3tools/contracts";
import { assert, it } from "@effect/vitest";
import { forkIdentity } from "@t3tools/shared/fork/identity";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as EnvironmentAuth from "./EnvironmentAuth.ts";
import * as McpOAuth from "./McpOAuth.ts";
import * as ServerSecretStore from "./ServerSecretStore.ts";

// A writable copy, so a test can register an app as the copied profile's T3 Code once did.
vi.mock("@t3tools/shared/fork/policy", async (importOriginal) => {
  const original = await importOriginal<typeof import("@t3tools/shared/fork/policy")>();
  return { ...original, forkPolicy: { ...original.forkPolicy } };
});
const shipped = { ...forkPolicy };
afterEach(() => {
  Object.assign(forkPolicy, shipped);
});

const layerConfig = ServerConfig.layerTest(process.cwd(), { prefix: "t3-mcp-oauth-fork-test-" });

const layerMcpOAuth = McpOAuth.layer.pipe(
  Layer.provide(ServerSettings.layerTest({ linkedEnvironmentsEnabled: true })),
  Layer.provide(
    EnvironmentAuth.layer.pipe(
      Layer.provide(ManagedPolicy.layerTest()),
      Layer.provide(SqlitePersistence.layerMemory),
      Layer.provide(ServerEnvironment.layerIdentity),
    ),
  ),
  Layer.provideMerge(ServerSecretStore.layer),
  Layer.provide(layerConfig),
  Layer.provide(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
);

const outsideApp = { client_name: "Claude Desktop", redirect_uris: ["http://localhost/callback"] };
const urls = { issuer: "http://127.0.0.1:3773", resource: "http://127.0.0.1:3773/mcp" };

it.effect.skipIf(shipped.mcpForOtherApps)(
  "refuses agents in other apps at registration and at sign-in",
  () =>
    Effect.gen(function* () {
      const oauth = yield* McpOAuth.McpOAuth;
      Object.assign(forkPolicy, { mcpForOtherApps: true });
      const registered = yield* oauth.register(outsideApp);
      Object.assign(forkPolicy, shipped);

      const registration = yield* oauth.register(outsideApp).pipe(Effect.flip);
      const signIn = yield* oauth
        .validateAuthorization({
          urls,
          request: {
            response_type: "code",
            client_id: registered.clientId,
            redirect_uri: "http://localhost/callback",
            code_challenge: "DeB41nTVkPwpbbYecrnqtVq7VXLezustdHAK4SWt13c",
            code_challenge_method: "S256",
          },
        })
        .pipe(Effect.flip);

      const refusal = `${forkIdentity.appName} does not let agents in other apps connect.`;
      assert.equal(registration.error_description, refusal);
      assert.equal(signIn._tag === "McpOAuthPageError" ? signIn.description : undefined, refusal);
    }).pipe(Effect.provide(layerMcpOAuth)),
);

it.effect.skipIf(shipped.remoteEnvironments)(
  "tells another environment that linked environments are off here",
  () =>
    Effect.gen(function* () {
      const oauth = yield* McpOAuth.McpOAuth;
      const error = yield* oauth
        .register({ ...outsideApp, software_id: MCP_PEER_LINK_SOFTWARE_ID })
        .pipe(Effect.flip);
      assert.equal(
        error.error_description,
        `Linked environments are off in ${forkIdentity.appName}.`,
      );
    }).pipe(Effect.provide(layerMcpOAuth)),
);
