import type { ForkColorFileContent } from "@t3tools/contracts/rpc";
import { THEME_CSS_MAX_LENGTH } from "@t3tools/contracts/server";
import {
  COLOR_FILE_DEFAULTS_NAME,
  COLOR_FILE_NAME,
  renderColorFile,
  renderColorFileDefaults,
} from "@t3tools/shared/fork/colorFile";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import { themeCssLoadsRemoteFiles } from "@t3tools/shared/themeCss";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

import * as ServerConfig from "../config.ts";
import { readThemeFileGuarded } from "../environmentTheme.ts";

/**
 * The colour file `t13z-colors.css` (fork/FORK.md, "Stream colours"): its last accepted content first,
 * then each accepted change. Without the layer, as in tests that build the RPC handlers alone, it
 * serves no overrides.
 */
export class ForkColorFile extends Context.Reference<{
  readonly changes: Stream.Stream<ForkColorFileContent>;
}>("t13z/fork/ForkColorFile", {
  defaultValue: () => ({ changes: Stream.make({ css: "" }) }),
}) {}

/** Why `css` is refused, or null. The same checks and limit as a theme's custom CSS. */
export function colorFileProblem(css: string): string | null {
  if (css.length > THEME_CSS_MAX_LENGTH) {
    return `it is longer than ${THEME_CSS_MAX_LENGTH} characters`;
  }
  if (themeCssLoadsRemoteFiles(css)) {
    return "it loads files: remove @import, image-set() and any url() that is not data: or #id";
  }
  return null;
}

// Characters to bytes, at most four per character in UTF-8.
const MAX_FILE_BYTES = 4 * THEME_CSS_MAX_LENGTH;
// A save emits several events, and fs.watch can fire before the content is flushed.
const SAVE_DEBOUNCE = Duration.millis(100);

/**
 * Creates the colour file when it is missing, rewrites the reference copy, reads the file and
 * keeps watching it. `enabled` false does none of that and serves no overrides.
 */
export const makeForkColorFile = Effect.fn("ForkColorFile.make")(function* (options: {
  readonly stateDir: string;
  readonly enabled: boolean;
}) {
  const current = yield* SubscriptionRef.make("");
  const service = {
    changes: SubscriptionRef.changes(current).pipe(
      Stream.changes,
      Stream.map((css): ForkColorFileContent => ({ css })),
    ),
  };
  if (!options.enabled) return { ...service, refresh: Effect.void };

  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const filePath = path.join(options.stateDir, COLOR_FILE_NAME);
  const defaultsPath = path.join(options.stateDir, COLOR_FILE_DEFAULTS_NAME);

  // Exclusive create: an existing file, or anything else at the path, is never touched.
  yield* fs.writeFileString(filePath, renderColorFile(), { flag: "wx" }).pipe(
    Effect.catchIf(
      (error) => error._tag === "PlatformError" && error.reason._tag === "AlreadyExists",
      () => Effect.void,
    ),
    Effect.ignoreCause({ log: true }),
  );
  // Removed first, so a link left at the path is replaced rather than written through.
  yield* fs
    .remove(defaultsPath, { force: true })
    .pipe(
      Effect.andThen(fs.writeFileString(defaultsPath, renderColorFileDefaults(), { flag: "wx" })),
      Effect.ignoreCause({ log: true }),
    );

  const refreshSemaphore = yield* Semaphore.make(1);
  const refresh = refreshSemaphore.withPermits(1)(
    Effect.gen(function* () {
      let missing = false;
      const raw = readThemeFileGuarded(filePath, MAX_FILE_BYTES, () => {
        missing = true;
      });
      if (raw === null) {
        if (missing) return yield* SubscriptionRef.set(current, "");
        return yield* Effect.logWarning(
          `${COLOR_FILE_NAME} was not applied: it could not be read, is not a plain file or is over ${MAX_FILE_BYTES} bytes. The app keeps its last good colours.`,
          { path: filePath },
        );
      }
      const problem = colorFileProblem(raw);
      if (problem !== null) {
        return yield* Effect.logWarning(
          `${COLOR_FILE_NAME} was not applied: ${problem}. The app keeps its last good colours.`,
          { path: filePath },
        );
      }
      yield* SubscriptionRef.set(current, raw.trim() === "" ? "" : raw);
    }),
  );

  // The first read waits for the watch, so a save in between is not missed. A missing directory
  // or a failed watch ends the stream and completes the wait, so start-up never hangs on it.
  const watchReady = yield* Deferred.make<void>();
  const markWatchReady = () => Deferred.doneUnsafe(watchReady, Exit.void);
  // A watch on the directory, not the file: editors save by renaming over it.
  yield* fs.watch(options.stateDir, { onReady: markWatchReady }).pipe(
    Stream.ensuring(Effect.sync(markWatchReady)),
    Stream.filter((event) => path.basename(event.path) === COLOR_FILE_NAME),
    Stream.debounce(SAVE_DEBOUNCE),
    Stream.runForEach(() => refresh),
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.void
        : Effect.logWarning(`${COLOR_FILE_NAME} is no longer watched, so saves need a restart`, {
            cause: Cause.pretty(cause),
          }),
    ),
    Effect.forkScoped,
  );
  yield* Deferred.await(watchReady);
  yield* refresh;
  return { ...service, refresh };
});

export const layer = Layer.effect(
  ForkColorFile,
  Effect.gen(function* () {
    const { stateDir } = yield* ServerConfig.ServerConfig;
    const { changes } = yield* makeForkColorFile({ stateDir, enabled: forkPolicy.colorFile });
    return { changes };
  }),
);
