import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { hasClaudeInChromeExtension } from "../provider/Drivers/ClaudeChrome.ts";

it.effect("finds an installed Claude in Chrome extension only while the switch is on", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const home = yield* fileSystem.makeTempDirectoryScoped({ prefix: "t13z-claude-chrome-" });
    yield* fileSystem.makeDirectory(
      path.join(home, ".config/google-chrome/Default/Extensions/fcoeoabgfenejglbffodgkkbkcdhcgfn"),
      { recursive: true },
    );
    const found = yield* hasClaudeInChromeExtension({
      platform: "linux",
      home,
      environment: {},
    });
    assert.strictEqual(found, forkPolicy.claudeInChrome);
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
