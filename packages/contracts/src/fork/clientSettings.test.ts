import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { ClientSettingsPatch, ClientSettingsSchema, DEFAULT_CLIENT_SETTINGS } from "../settings.ts";
import { forkClientSettingsDefaults } from "./clientSettings.ts";

const decode = Schema.decodeUnknownSync(ClientSettingsSchema);
const decodePatch = Schema.decodeSync(ClientSettingsPatch);

describe("fork client settings", () => {
  it("default to the project-organised sidebar with two-line rows", () => {
    expect(DEFAULT_CLIENT_SETTINGS.boringSidebarEnabled).toBe(
      forkClientSettingsDefaults.boringSidebarEnabled,
    );
    expect(DEFAULT_CLIENT_SETTINGS.boringSidebarMultilineRows).toBe(
      forkClientSettingsDefaults.boringSidebarMultilineRows,
    );
    expect(DEFAULT_CLIENT_SETTINGS.threadRowDetailsItems).toEqual({});
  });

  it("keep a stored false, so a copied profile keeps its choice", () => {
    const settings = decode({ boringSidebarEnabled: false, boringSidebarMultilineRows: false });
    expect(settings.boringSidebarEnabled).toBe(false);
    expect(settings.boringSidebarMultilineRows).toBe(false);
  });

  it("decode and patch the thread row details overrides", () => {
    expect(decode({ threadRowDetailsItems: { machine: true } }).threadRowDetailsItems).toEqual({
      machine: true,
    });
    expect(decodePatch({ threadRowDetailsItems: { branch: false } })).toEqual({
      threadRowDetailsItems: { branch: false },
    });
  });
});
