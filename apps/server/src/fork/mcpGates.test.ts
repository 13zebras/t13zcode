// oxlint-disable effecttsgo/node-builtin-import -- a local HTTP server stands in for an MCP server.
import * as NodeHttp from "node:http";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Path from "effect/Path";
import { vi } from "vite-plus/test";

import * as AgentMcpServers from "../mcp/AgentMcpServers.ts";
import * as McpServerIcons from "../mcp/McpServerIcons.ts";
import * as ServerSettings from "../serverSettings.ts";

vi.mock("@t3tools/shared/fork/policy", async (load) =>
  (await import("@t3tools/shared/fork/testing")).withSwitchesOff(await load(), "externalIcons"),
);

it.effect("looks up no MCP server icon while external icons are off", () =>
  Effect.gen(function* () {
    let requests = 0;
    const server = yield* Effect.acquireRelease(
      Effect.promise(
        () =>
          new Promise<NodeHttp.Server>((resolve) => {
            const created = NodeHttp.createServer((_request, response) => {
              requests += 1;
              response.writeHead(404).end();
            });
            created.listen(0, "127.0.0.1", () => resolve(created));
          }),
      ),
      (created) => Effect.sync(() => created.close()),
    );
    const { port } = server.address() as { readonly port: number };
    const icons = yield* McpServerIcons.McpServerIcons;
    assert.isUndefined(yield* icons.iconFor(`http://127.0.0.1:${port}/mcp`));
    assert.isUndefined(
      yield* icons.iconFor(`http://127.0.0.1:${port}/mcp`, { authorization: "x" }),
    );
    assert.strictEqual(requests, 0);
  }).pipe(
    Effect.scoped,
    Effect.provide(McpServerIcons.layer.pipe(Layer.provide(FetchHttpClient.layer))),
  ),
);

it.effect("reads the config of no hidden provider", () =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const home = yield* fs.makeTempDirectoryScoped();
    const notes = JSON.stringify({ mcpServers: { notes: { command: "notes-mcp", args: [] } } });
    yield* fs.writeFileString(path.join(home, ".claude.json"), notes);
    for (const dir of [".cursor", ".kiro/settings", ".gemini/antigravity", ".fx"]) {
      yield* fs.makeDirectory(path.join(home, dir), { recursive: true });
    }
    for (const file of [
      ".cursor/mcp.json",
      ".kiro/settings/mcp.json",
      ".gemini/antigravity/mcp_config.json",
      ".fx/mcp.json",
    ]) {
      yield* fs.writeFileString(path.join(home, file), notes);
    }
    const { servers } = yield* (yield* AgentMcpServers.AgentMcpServers).list.pipe(
      Effect.provideService(HostProcess.HomeDirectory, home),
      Effect.provideService(HostProcess.Environment, {}),
    );
    assert.deepStrictEqual(
      servers.flatMap(({ sources }) => sources.map(({ agent }) => agent)),
      ["Claude", "Antigravity"],
    );
  }).pipe(
    Effect.scoped,
    Effect.provide(
      AgentMcpServers.layer.pipe(
        Layer.provideMerge(ServerSettings.ServerSettingsService.layerTest()),
        Layer.provideMerge(NodeServices.layer),
      ),
    ),
  ),
);
