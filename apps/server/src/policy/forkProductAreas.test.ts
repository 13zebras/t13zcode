import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import {
  AuthOrchestrationOperateScope,
  AuthOrchestrationReadScope,
  AuthSourceControlWriteScope,
  EnvironmentAuthorizationError,
} from "@t3tools/contracts/auth";
import { RpcScopeAuthorization, WS_METHODS } from "@t3tools/contracts/rpc";
import { assert, it } from "@effect/vitest";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import * as RpcAuthorization from "../auth/RpcAuthorization.ts";
import * as ServerSecretStore from "../auth/ServerSecretStore.ts";
import * as ServerConfig from "../config.ts";
import * as ServerEnvironment from "../environment/ServerEnvironment.ts";
import * as ServerSettings from "../serverSettings.ts";

const isAuthorizationError = Schema.is(EnvironmentAuthorizationError);

// Each call passes the middleware a handler that does nothing, and answers "handled" if it ran.
const callThroughAuthorization = (method: string) =>
  Effect.gen(function* () {
    const middleware = yield* RpcScopeAuthorization;
    type Handler = Parameters<typeof middleware>[0];
    type Options = Parameters<typeof middleware>[1];
    yield* middleware(
      Effect.void as unknown as Handler,
      {
        rpc: { _tag: method },
        payload: {},
      } as unknown as Options,
    );
    return "handled";
  }).pipe(
    Effect.scoped,
    Effect.provide(
      RpcAuthorization.layer([
        AuthOrchestrationReadScope,
        AuthOrchestrationOperateScope,
        AuthSourceControlWriteScope,
      ]),
    ),
    Effect.catch((error) =>
      Effect.succeed(isAuthorizationError(error) ? error.message : String(error)),
    ),
  );

it.effect("refuses each switched-off area's RPC methods, naming the app, before they run", () =>
  Effect.gen(function* () {
    const refusedWhileOff = (enabled: boolean, answer: string) =>
      enabled ? answer === "handled" : answer.includes("t13z Code");
    assert.isTrue(
      refusedWhileOff(
        forkPolicy.issues,
        yield* callThroughAuthorization(WS_METHODS.issueTrackersList),
      ),
    );
    assert.isTrue(
      refusedWhileOff(forkPolicy.issues, yield* callThroughAuthorization(WS_METHODS.issuesList)),
    );
    assert.isTrue(
      refusedWhileOff(
        forkPolicy.workflows,
        yield* callThroughAuthorization(WS_METHODS.workflowsCounts),
      ),
    );
    assert.isTrue(
      refusedWhileOff(
        forkPolicy.wrapped,
        yield* callThroughAuthorization(WS_METHODS.serverGetWrappedHistory),
      ),
    );
    assert.isTrue(
      refusedWhileOff(
        forkPolicy.pullRequestPages,
        yield* callThroughAuthorization(WS_METHODS.pullRequestsGenerateReviewGuide),
      ),
    );
    assert.isTrue(
      refusedWhileOff(
        forkPolicy.pullRequestPages,
        yield* callThroughAuthorization(WS_METHODS.pullRequestsComment),
      ),
    );
  }),
);

it.effect("keeps the RPC methods the pull request badge and scheduled tasks use", () =>
  Effect.gen(function* () {
    for (const method of [
      WS_METHODS.pullRequestsSummary,
      WS_METHODS.pullRequestsChecks,
      WS_METHODS.pullRequestsSubscribeRefreshes,
      WS_METHODS.pullRequestsSubscribeLinkedThreadRefreshes,
      WS_METHODS.pullRequestsList,
      WS_METHODS.pullRequestsFilterOptions,
      WS_METHODS.pullRequestsRunAction,
      WS_METHODS.pullRequestsLinkedThreads,
      WS_METHODS.scheduledTasksSubscribe,
    ]) {
      assert.equal(yield* callThroughAuthorization(method), "handled", method);
    }
  }),
);

it.layer(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer))("server capabilities", (it) => {
  it.effect("advertises issues only while their switch is on, and pull requests always", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const baseDir = yield* fs.makeTempDirectoryScoped();
      const descriptor = yield* Effect.gen(function* () {
        const environment = yield* ServerEnvironment.ServerEnvironment;
        return yield* environment.getDescriptor;
      }).pipe(
        Effect.provide(
          ServerEnvironment.layer.pipe(
            Layer.provide(ServerSecretStore.layer),
            Layer.provide(ServerSettings.layerTest()),
            Layer.provide(ServerConfig.layerTest(process.cwd(), baseDir)),
          ),
        ),
      );
      const { capabilities } = descriptor;
      assert.equal(capabilities.issues, forkPolicy.issues);
      assert.equal(capabilities.issueLinkedThreads, forkPolicy.issues);
      assert.equal(capabilities.issueTrackerAccounts, forkPolicy.issues);
      assert.equal(capabilities.triage, forkPolicy.issues);
      assert.equal(capabilities.wrappedHistory, forkPolicy.wrapped);
      // The thread-row badge and auto-settle of merged threads read these.
      assert.isTrue(capabilities.pullRequests);
      assert.isTrue(capabilities.pullRequestChecks);
      assert.isTrue(capabilities.threadPullRequests);
      assert.isTrue(capabilities.linkedThreadRefreshes);
      assert.isTrue(capabilities.scheduledTaskThreadModes);
    }),
  );
});
