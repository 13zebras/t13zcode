// oxlint-disable effecttsgo/node-builtin-import -- CLI integration exercises Node HTTP and filesystem boundaries.
import * as NodeHttp from "node:http";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ORCHESTRATION_PROTOCOL_VERSION } from "@t3tools/contracts";
import { forkIdentity } from "@t3tools/shared/fork/identity";
import * as NetService from "@t3tools/shared/Net";
import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { Command } from "effect/cli";
import { ChildProcessSpawner } from "effect/process";
import * as TestConsole from "effect/testing/TestConsole";
import { vi } from "vite-plus/test";

import { cli } from "../binCli.ts";
import {
  makePersistedServerRuntimeState,
  persistServerRuntimeState,
} from "../serverRuntimeState.ts";

vi.mock("@t3tools/shared/fork/policy", async (load) =>
  (await import("@t3tools/shared/fork/testing")).withSwitchesOff(await load(), "networkAccess"),
);

const runPair = (args: ReadonlyArray<string>) =>
  Command.runWith(cli, { version: "0.0.0" })(["pair", ...args]).pipe(
    Effect.provideService(
      ChildProcessSpawner.ChildProcessSpawner,
      ChildProcessSpawner.make(() => Effect.die("tailscale must not run")),
    ),
  );

// A running local server, as `t3 pair` finds it through its recorded runtime state.
const withLocalServer = <A, E, R>(
  run: (origin: string, baseDir: string) => Effect.Effect<A, E, R>,
) =>
  Effect.acquireUseRelease(
    Effect.callback<NodeHttp.Server>((resume) => {
      const server = NodeHttp.createServer((request, response) => {
        if (request.url !== "/.well-known/t3/environment") {
          response.writeHead(404);
          response.end();
          return;
        }
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            environmentId: "pair-fork-test-environment",
            label: "pair-fork-test",
            platform: { os: "darwin", arch: "arm64" },
            serverVersion: "0.0.1",
            orchestrationProtocolVersion: ORCHESTRATION_PROTOCOL_VERSION,
            capabilities: { repositoryIdentity: true },
          }),
        );
      });
      server.listen(0, "127.0.0.1", () => resume(Effect.succeed(server)));
    }),
    (server) =>
      Effect.gen(function* () {
        const address = server.address();
        if (address === null || typeof address === "string") {
          return yield* Effect.die(new Error("Expected a TCP address"));
        }
        const baseDir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-pair-fork-test-"));
        yield* persistServerRuntimeState({
          path: NodePath.join(baseDir, "userdata", "server-runtime.json"),
          state: yield* makePersistedServerRuntimeState({
            config: { host: "127.0.0.1", devUrl: undefined },
            port: address.port,
          }),
        });
        return yield* run(`http://127.0.0.1:${String(address.port)}`, baseDir);
      }),
    (server) => Effect.sync(() => server.close()),
  );

const layerCli = Layer.mergeAll(
  NodeServices.layer,
  NodeCrypto.layer,
  NetService.layer,
  TestConsole.layer,
  FetchHttpClient.layer,
);

it.effect("pairs a browser on this Mac and refuses Tailscale Serve", () =>
  withLocalServer((origin, baseDir) =>
    Effect.gen(function* () {
      yield* runPair(["--base-dir", baseDir]);
      const output = (yield* TestConsole.logLines).filter((line) => typeof line === "string");
      assert.isTrue(output.some((line) => line.includes(`Pairing URL: ${origin}/pair#token=`)));

      const tailscale = yield* runPair(["--base-dir", baseDir, "--tailscale"]).pipe(Effect.exit);
      assert.equal(tailscale._tag, "Failure");
      assert.include(
        String(tailscale),
        `${forkIdentity.appName}'s policy does not allow remote clients, so Tailscale Serve cannot be turned on.`,
      );
    }),
  ).pipe(Effect.provide(layerCli)),
);
