import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, it } from "@effect/vitest";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import { symlinksSupported } from "@t3tools/shared/testing/symlinks";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { prepareAntigravityProfile } from "../provider/antigravityAuthSupport.ts";
import {
  antigravitySessionSystemPromptAppend,
  antigravityUserConfigDirectories,
  antigravityUserConfigFilesFor,
} from "./antigravityUserConfig.ts";

const files = [["AGENTS.md"], ["config", "skills.json"], ["config", "mcp_config.json"]] as const;

describe("antigravityUserConfig", () => {
  it("leaves out the MCP config unless antigravityUserMcpConfig is on", () => {
    expect(forkPolicy.antigravityUserMcpConfig).toBe(false);
    expect(antigravityUserConfigFilesFor(files)).toEqual([
      ["AGENTS.md"],
      ["config", "skills.json"],
    ]);
    expect(antigravityUserConfigFilesFor(files, false)).toHaveLength(2);
    expect(antigravityUserConfigFilesFor(files, true)).toEqual(files);
    expect(antigravityUserConfigDirectories).toEqual([["config", "plugins"]]);
  });

  it("appends configured non-t3 MCP server retry guidance only when user servers exist", () => {
    const base = "<pull_request_linking>base</pull_request_linking>";
    expect(antigravitySessionSystemPromptAppend(base, { mcpServers: [] })).toBe(base);
    expect(
      antigravitySessionSystemPromptAppend(base, {
        mcpServers: [{ name: "t3-code" }],
        httpMcpServers: [{ name: "t3-code" }],
      }),
    ).toBe(base);

    const appended = antigravitySessionSystemPromptAppend(base, {
      httpMcpServers: [{ name: "t3-code" }, { name: "executor" }],
      mcpServers: [{ name: "t3-code" }, { name: "executor" }, { name: "linear" }],
    });
    expect(appended).toContain(base);
    expect(appended).toContain("Configured MCP servers for this session: executor, linear.");
    expect(appended).toContain("<appDataDir>/mcp/<serverName>/");
    expect(appended).toContain("try again once");
  });

  it.layer(NodeServices.layer)("profile preparation", (it) => {
    it.effect.skipIf(!symlinksSupported)(
      "links ~/.gemini/config/plugins into the profile and cleans up when removed",
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const temporaryDirectory = yield* fs.makeTempDirectoryScoped();
          const userHome = path.join(temporaryDirectory, "home");
          const profileDirectory = path.join(temporaryDirectory, "profile");
          const userPlugins = path.join(userHome, ".gemini", "config", "plugins");
          const profilePlugins = path.join(profileDirectory, "config", "plugins");
          yield* fs.makeDirectory(path.join(userPlugins, "demo"), { recursive: true });

          yield* prepareAntigravityProfile({ profileDirectory, userHome });
          expect(yield* fs.readLink(profilePlugins)).toBe(userPlugins);
          expect(yield* fs.exists(path.join(profilePlugins, "demo"))).toBe(true);

          yield* fs.remove(userPlugins, { recursive: true });
          yield* prepareAntigravityProfile({ profileDirectory, userHome });
          expect(yield* fs.exists(profilePlugins)).toBe(false);
        }),
    );
  });
});
