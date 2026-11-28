import { DEFAULT_UNIFIED_SETTINGS, type UnifiedSettings } from "@t3tools/contracts/settings";
import * as Schema from "effect/Schema";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { TYPOGRAPHY_ADVANCED_STORAGE_KEY } from "~/appearanceFonts";
import { TypographySection } from "~/components/settings/TypographySettings";
import { removeLocalStorageItem, writeLocalStorageValue } from "~/hooks/useLocalStorage";
import { render } from "../../test/render";

// A small settings store stands in for the device settings, so the test sees what the rows write.
const store = vi.hoisted(() => {
  let current: Record<string, unknown> = {};
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    replace(next: Record<string, unknown>) {
      current = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

vi.mock(import("~/components/settings/useScopedSettings"), async (original) => {
  const { useSyncExternalStore } = await import("react");
  return {
    ...(await original()),
    useScopedSettings: ((selector?: (settings: UnifiedSettings) => unknown) => {
      const settings = useSyncExternalStore(store.subscribe, store.get) as UnifiedSettings;
      return selector ? selector(settings) : settings;
    }) as never,
    useUpdateScopedSettings: (() => (patch: Record<string, unknown>) =>
      store.replace({ ...store.get(), ...patch })) as never,
  };
});
// The previews mount Ghostty and Shiki, which this test does not exercise.
vi.mock(import("~/components/settings/SettingsFontPreviews"), () => ({
  CodeFontPreview: () => <div />,
  PromptFontPreview: () => <div />,
  TerminalFontPreview: () => <div />,
}));

function setup(separateFonts: boolean) {
  store.replace({ ...DEFAULT_UNIFIED_SETTINGS });
  writeLocalStorageValue(TYPOGRAPHY_ADVANCED_STORAGE_KEY, separateFonts, false, Schema.Boolean);
  return { [Symbol.dispose]: () => removeLocalStorageItem(TYPOGRAPHY_ADVANCED_STORAGE_KEY) };
}

const stored = () => store.get() as unknown as UnifiedSettings;

describe("region font settings", () => {
  it("saves a region size and typeface and resets them to Follow Interface", async () => {
    using _storage = setup(true);
    await using screen = await render(<TypographySection />);

    for (const title of [
      "Interface font",
      "Sidebar projects font",
      "Sidebar threads font",
      "Prompt font",
      "Conversation font",
      "Work log font",
      "Code font",
      "Terminal font",
      "Menus and chrome font",
    ]) {
      await expect.element(screen.getByRole("heading", { name: title })).toBeVisible();
    }

    const size = screen.getByRole("combobox", { name: "Conversation font size" });
    // Following the Interface size, the row shows it.
    await expect
      .element(size)
      .toHaveTextContent(`${DEFAULT_UNIFIED_SETTINGS.fontSizeInterface} px`);
    await userEvent.click(size);
    await userEvent.click(page.getByRole("option", { name: "24 px" }));
    await vi.waitFor(() => expect(stored().fontSizeConversation).toBe(24));
    await expect.element(size).toHaveTextContent("24 px");

    const family = screen.getByRole("textbox", { name: "Conversation font family" });
    await family.fill("monospace");
    await userEvent.keyboard("{Enter}");
    await vi.waitFor(() => expect(stored().fontFamilyConversation).toBe("monospace"));

    await userEvent.click(
      screen.getByRole("button", { name: "Reset conversation font to follow the interface" }),
    );
    await vi.waitFor(() => {
      expect(stored().fontSizeConversation).toBeNull();
      expect(stored().fontFamilyConversation).toBeNull();
    });
    await expect.element(family).toHaveValue("");
    await expect
      .element(
        screen.getByRole("button", { name: "Reset conversation font to follow the interface" }),
      )
      .not.toBeInTheDocument();
  });

  it("hides the region rows while Separate fonts is off, like the prompt and terminal rows", async () => {
    using _storage = setup(false);
    await using screen = await render(<TypographySection />);

    await expect.element(screen.getByRole("heading", { name: "Interface font" })).toBeVisible();
    await expect
      .element(screen.getByRole("heading", { name: "Conversation font" }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("heading", { name: "Sidebar threads font" }))
      .not.toBeInTheDocument();
  });
});
