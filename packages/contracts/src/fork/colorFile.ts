import * as Schema from "effect/Schema";
import * as Rpc from "effect/rpc/Rpc";

import { EnvironmentAuthorizationError } from "../auth.ts";
import { THEME_CSS_MAX_LENGTH } from "../server.ts";

/** The colour file's subscription (fork/FORK.md, "Stream colours"). */
export const FORK_COLOR_FILE_WS_METHOD = "server.forkSubscribeColorFile" as const;

/** The colour file's last accepted content. An empty string means no overrides. */
export const ForkColorFileContent = Schema.Struct({
  css: Schema.String.check(Schema.isMaxLength(THEME_CSS_MAX_LENGTH)),
});
export type ForkColorFileContent = typeof ForkColorFileContent.Type;

/** The current content first, then each accepted change. */
export const ForkSubscribeColorFileRpc = Rpc.make(FORK_COLOR_FILE_WS_METHOD, {
  payload: Schema.Struct({}),
  success: ForkColorFileContent,
  error: EnvironmentAuthorizationError,
  stream: true,
});
