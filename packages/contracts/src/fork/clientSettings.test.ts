import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";

import { ClientSettingsSchema, DEFAULT_CLIENT_SETTINGS } from "../settings.ts";
import { ForkClientSettingsPatchFields, forkClientSettingsDefaults } from "./clientSettings.ts";

const decode = Schema.decodeUnknownSync(ClientSettingsSchema);
const decodePatch = Schema.decodeUnknownSync(Schema.Struct(ForkClientSettingsPatchFields));
const encode = Schema.encodeSync(ClientSettingsSchema);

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

  it("play notification sounds at full volume by default and keep a stored level", () => {
    expect(DEFAULT_CLIENT_SETTINGS.notificationSoundVolume).toBe(100);
    const stored = encode({ ...DEFAULT_CLIENT_SETTINGS, notificationSoundVolume: 30 });
    expect(decode(stored).notificationSoundVolume).toBe(30);
    expect(decodePatch({ notificationSoundVolume: 5 })).toEqual({ notificationSoundVolume: 5 });
    expect(() => decodePatch({ notificationSoundVolume: 0 })).toThrow();
  });

  it.each([
    [0, 5],
    [-20, 5],
    [250, 100],
    [42.4, 42],
    ["loud", 100],
    [null, 100],
    [Number.NaN, 100],
  ])("read a stored volume of %s as %s without losing the other settings", (stored, volume) => {
    const settings = decode({ notificationSoundVolume: stored, notificationMode: "sound" });
    expect(settings.notificationSoundVolume).toBe(volume);
    expect(settings.notificationMode).toBe("sound");
  });
});
