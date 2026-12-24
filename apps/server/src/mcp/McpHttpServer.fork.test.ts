import { expect, it } from "@effect/vitest";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
import * as HttpBody from "effect/http/HttpBody";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpRouter from "effect/http/HttpRouter";

import * as ServerConfig from "../config.ts";
import * as ServerHttp from "../http.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as McpHttpServer from "./McpHttpServer.ts";
import * as McpInvocationContext from "./McpInvocationContext.ts";
import * as McpSessionRegistry from "./McpSessionRegistry.ts";
import * as McpToolAccess from "./McpToolAccess.ts";

const environmentId = EnvironmentId.make("environment-mcp-fork-test");
const agentToken = "agentTokenWithoutDots";
const outsideToken = "outside-payload.outside-signature";

const agentScope: McpInvocationContext.McpThreadInvocationScope = {
  environmentId,
  requestNamespace: "provider-session",
  thread: {
    threadId: ThreadId.make("thread-agent"),
    providerSessionId: "provider-session",
    providerInstanceId: ProviderInstanceId.make("codex"),
  },
  client: undefined,
  capabilities: new Set(["orchestration"]),
  issuedAt: 1,
};

const outsideScope: McpInvocationContext.McpInvocationScope = {
  environmentId,
  requestNamespace: "client:session-1",
  thread: undefined,
  client: { sessionId: "session-1", label: "Claude Desktop", access: "auto" },
  capabilities: new Set(["orchestration"]),
  issuedAt: 1,
};

const ProbeToolkit = Toolkit.make(
  Tool.make("probe", {
    description: "Reports the caller.",
    success: Schema.Struct({ ok: Schema.Boolean }),
    failure: OrchestratorMcpFailure,
    failureMode: "return",
    dependencies: [McpInvocationContext.McpInvocationContext],
  }),
);

const serverLayer = McpHttpServer.layerMcpTransport(
  McpHttpServer.toolkitRegistration(
    ProbeToolkit,
    McpToolAccess.toLayer(ProbeToolkit, {
      probe: McpToolAccess.reads(() => Effect.succeed({ ok: true })),
    }),
  ),
).pipe(
  Layer.provide(ServerSettings.layerTest()),
  Layer.provide(
    Layer.mock(McpSessionRegistry.McpSessionRegistry)({
      resolve: (token) => Effect.succeed(token === agentToken ? agentScope : undefined),
    }),
  ),
  Layer.provide(
    Layer.succeed(McpHttpServer.McpClientAuthenticator, {
      authenticate: (request) =>
        Effect.succeed(
          request.headers.authorization === `Bearer ${outsideToken}` ? outsideScope : undefined,
        ),
    }),
  ),
  Layer.provide(ServerHttp.layerBrowserApiCors),
  Layer.provide(
    ServerConfig.layerTest(process.cwd(), { prefix: "t3-mcp-fork-test-" }).pipe(
      Layer.provide(NodeServices.layer),
    ),
  ),
);

it.effect("keeps the app's own agents on /mcp while outside agents are off", () =>
  Effect.scoped(
    Effect.gen(function* () {
      yield* HttpRouter.serve(serverLayer, { disableListenLog: true, disableLogger: true }).pipe(
        Layer.build,
      );
      const httpClient = yield* HttpClient.HttpClient;
      const initialize = (token: string) =>
        httpClient.post("/mcp", {
          headers: {
            accept: "application/json, text/event-stream",
            authorization: `Bearer ${token}`,
          },
          body: HttpBody.text(
            `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"probe","version":"1.0.0"}}}`,
            "application/json",
          ),
        });

      expect((yield* initialize(agentToken)).status).toBe(200);
      const outside = yield* initialize(outsideToken);
      expect(outside.status).toBe(forkPolicy.mcpForOtherApps ? 200 : 403);
      if (!forkPolicy.mcpForOtherApps) {
        expect(yield* outside.json).toMatchObject({ error: "outside_agents_off" });
      }
    }),
  ).pipe(Effect.provide(NodeHttpServer.layerTest)),
);
