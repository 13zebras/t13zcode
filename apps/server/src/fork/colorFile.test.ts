import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import {
  COLOR_FILE_DEFAULTS_NAME,
  COLOR_FILE_NAME,
  renderColorFile,
  renderColorFileDefaults,
} from "@t3tools/shared/fork/colorFile";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";

import { colorFileProblem, makeForkColorFile } from "./colorFile.ts";

const inStateDir = Effect.fn(function* (enabled = true, seed?: Record<string, string>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const stateDir = yield* fs.makeTempDirectoryScoped({ prefix: "t13z-color-file-" });
  for (const [name, content] of Object.entries(seed ?? {})) {
    yield* fs.writeFileString(path.join(stateDir, name), content);
  }
  const service = yield* makeForkColorFile({ stateDir, enabled });
  const filePath = path.join(stateDir, COLOR_FILE_NAME);
  const current = Stream.runHead(service.changes).pipe(
    Effect.map((css) => Option.getOrThrow(css).css),
  );
  return {
    ...service,
    fs,
    stateDir,
    filePath,
    defaultsPath: path.join(stateDir, COLOR_FILE_DEFAULTS_NAME),
    current,
  };
});

const OWNER_CSS = ".dark { --fork-reply-link: hsl(10 90% 60%); }\n";

describe("fork colour file", () => {
  it.effect("creates the file and its reference copy, and serves the new file", () =>
    Effect.gen(function* () {
      const { fs, filePath, defaultsPath, current } = yield* inStateDir();
      assert.equal(yield* fs.readFileString(filePath), renderColorFile());
      assert.equal(yield* fs.readFileString(defaultsPath), renderColorFileDefaults());
      assert.equal(yield* current, renderColorFile());
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("never overwrites the owner's file, and rewrites the reference copy", () =>
    Effect.gen(function* () {
      const { fs, filePath, defaultsPath, current } = yield* inStateDir(true, {
        [COLOR_FILE_NAME]: OWNER_CSS,
        [COLOR_FILE_DEFAULTS_NAME]: "stale",
      });
      assert.equal(yield* fs.readFileString(filePath), OWNER_CSS);
      assert.equal(yield* fs.readFileString(defaultsPath), renderColorFileDefaults());
      assert.equal(yield* current, OWNER_CSS);
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("keeps the last good content when a save is refused, and clears on delete", () =>
    Effect.gen(function* () {
      const { fs, filePath, refresh, current } = yield* inStateDir(true, {
        [COLOR_FILE_NAME]: OWNER_CSS,
      });

      yield* fs.writeFileString(
        filePath,
        `@import url("https://example.com/x.css");\n${OWNER_CSS}`,
      );
      yield* refresh;
      assert.equal(yield* current, OWNER_CSS);

      yield* fs.writeFileString(filePath, "x".repeat(100_001));
      yield* refresh;
      assert.equal(yield* current, OWNER_CSS);

      yield* fs.writeFileString(filePath, "  \n");
      yield* refresh;
      assert.equal(yield* current, "");

      yield* fs.writeFileString(filePath, OWNER_CSS);
      yield* refresh;
      assert.equal(yield* current, OWNER_CSS);

      yield* fs.remove(filePath);
      yield* refresh;
      assert.equal(yield* current, "");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it.effect("writes nothing and serves no overrides when switched off", () =>
    Effect.gen(function* () {
      const { fs, stateDir, current } = yield* inStateDir(false);
      assert.deepEqual(yield* fs.readDirectory(stateDir), []);
      assert.equal(yield* current, "");
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );

  it("refuses what a theme's custom CSS refuses", () => {
    assert.isNull(colorFileProblem(OWNER_CSS));
    assert.isNotNull(colorFileProblem("a { background: url(https://example.com/a.png) }"));
    assert.isNotNull(colorFileProblem("x".repeat(100_001)));
  });

  // A real watch on the state directory: wall clock, like the settings file watch test.
  it.live("pushes a save to subscribers without a refresh call", () =>
    Effect.gen(function* () {
      const { fs, filePath, changes } = yield* inStateDir();
      yield* fs.writeFileString(filePath, OWNER_CSS);
      const seen = yield* changes.pipe(
        Stream.filter((content) => content.css === OWNER_CSS),
        Stream.runHead,
      );
      assert.isTrue(Option.isSome(seen));
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  );
});
