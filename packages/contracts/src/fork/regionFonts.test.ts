import { describe, expect, it } from "vite-plus/test";
import * as Schema from "effect/Schema";

import {
  ClientSettingsSchema,
  DEFAULT_CLIENT_SETTINGS,
  MAX_CODE_FONT_SIZE,
  MAX_INTERFACE_FONT_SIZE,
  MAX_PROMPT_FONT_SIZE,
  MAX_TERMINAL_FONT_SIZE,
} from "../settings.ts";
import { RegionFontSettingsFields, RegionFontSettingsPatchFields } from "./regionFonts.ts";

const decode = Schema.decodeUnknownSync(ClientSettingsSchema);
const encode = Schema.encodeSync(ClientSettingsSchema);
const decodePatch = Schema.decodeUnknownSync(Schema.Struct(RegionFontSettingsPatchFields));

const SIZE_KEYS = [
  "fontSizeSidebarProjects",
  "fontSizeSidebarThreads",
  "fontSizeConversation",
  "fontSizeWorkLog",
  "fontSizeChrome",
] as const;
const FAMILY_KEYS = [
  "fontFamilySidebar",
  "fontFamilyConversation",
  "fontFamilyWorkLog",
  "fontFamilyChrome",
] as const;

describe("region font settings", () => {
  it("are exactly the five sizes and four typefaces", () => {
    expect(Object.keys(RegionFontSettingsFields).toSorted()).toEqual(
      [...SIZE_KEYS, ...FAMILY_KEYS].toSorted(),
    );
  });

  it("default to Follow Interface, stored as null", () => {
    for (const key of [...SIZE_KEYS, ...FAMILY_KEYS]) {
      expect(DEFAULT_CLIENT_SETTINGS[key]).toBeNull();
      expect(decode({ [key]: null })[key]).toBeNull();
    }
  });

  it("accept 12 to 24 and reject 11 and 25, like the other sizes", () => {
    for (const key of SIZE_KEYS) {
      expect(decode({ [key]: 12 })[key]).toBe(12);
      expect(decode({ [key]: 24 })[key]).toBe(24);
      expect(() => decode({ [key]: 11 })).toThrow();
      expect(() => decode({ [key]: 25 })).toThrow();
      expect(() => decode({ [key]: 16.5 })).toThrow();
    }
  });

  it("keep a stored value through encode and decode", () => {
    const stored = encode({
      ...DEFAULT_CLIENT_SETTINGS,
      fontSizeConversation: 20,
      fontFamilySidebar: "Inter",
    });
    const settings = decode(JSON.parse(JSON.stringify(stored)));
    expect(settings.fontSizeConversation).toBe(20);
    expect(settings.fontFamilySidebar).toBe("Inter");
    expect(settings.fontSizeChrome).toBeNull();
  });

  it("patch a value and patch back to Follow Interface", () => {
    expect(decodePatch({ fontSizeWorkLog: 18, fontFamilyChrome: "Menlo" })).toEqual({
      fontSizeWorkLog: 18,
      fontFamilyChrome: "Menlo",
    });
    expect(decodePatch({ fontSizeWorkLog: null })).toEqual({ fontSizeWorkLog: null });
    expect(() => decodePatch({ fontSizeWorkLog: 25 })).toThrow();
  });
});

describe("existing font sizes", () => {
  it("go up to 24", () => {
    expect([
      MAX_INTERFACE_FONT_SIZE,
      MAX_PROMPT_FONT_SIZE,
      MAX_CODE_FONT_SIZE,
      MAX_TERMINAL_FONT_SIZE,
    ]).toEqual([24, 24, 24, 24]);
    const settings = decode({
      fontSizeInterface: 24,
      fontSizePrompt: 24,
      fontSizeCode: 24,
      fontSizeTerminal: 24,
    });
    expect(settings.fontSizeInterface).toBe(24);
    expect(settings.fontSizeCode).toBe(24);
    expect(() => decode({ fontSizeInterface: 25 })).toThrow();
    expect(() => decode({ fontSizeCode: 25 })).toThrow();
  });
});
