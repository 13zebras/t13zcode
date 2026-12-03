import "~/index.css";

import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

// The real settings store, with a write the test can hold back the way a slow desktop write does.
const persistence = vi.hoisted(() => ({ held: null as Promise<void> | null }));
vi.mock(import("~/hooks/useSettings"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    updateClientSettings: (patch: Parameters<typeof actual.updateClientSettings>[0]) =>
      actual.persistClientSettingsPatch(patch, async () => {
        await persistence.held;
      }),
  };
});

import { SidebarMenu, SidebarProvider } from "~/components/ui/sidebar";
import {
  __setClientSettingsForTests,
  getClientSettings,
  updateClientSettings,
} from "~/hooks/useSettings";
import { render } from "../../test/render";
import { ForkSoundControls } from "./SoundControls";

function renderControls(settings: Partial<typeof DEFAULT_CLIENT_SETTINGS>) {
  persistence.held = null;
  __setClientSettingsForTests({ ...DEFAULT_CLIENT_SETTINGS, ...settings });
  return render(
    <SidebarProvider>
      <SidebarMenu className="flex-row">
        <ForkSoundControls />
      </SidebarMenu>
    </SidebarProvider>,
  );
}

it("mutes and unmutes the sound half of the notification mode from the speaker button", async () => {
  await using screen = await renderControls({ notificationMode: "notifications-and-sound" });
  const speaker = screen.getByRole("button", { name: "Mute notification sounds" });
  await expect.element(speaker).toHaveAttribute("aria-pressed", "false");
  await expect.element(speaker).toHaveAttribute("data-fork-sound", "on");

  await userEvent.click(speaker);
  await expect.element(speaker).toHaveAttribute("aria-pressed", "true");
  await expect.element(speaker).toHaveAttribute("data-fork-sound", "muted");
  expect(getClientSettings().notificationMode).toBe("notifications");

  await userEvent.click(speaker);
  await expect.element(speaker).toHaveAttribute("aria-pressed", "false");
  expect(getClientSettings().notificationMode).toBe("notifications-and-sound");
});

it("stores the level the volume popup's slider is moved to, and stops at its floor", async () => {
  await using screen = await renderControls({ notificationSoundVolume: 15 });
  await userEvent.click(screen.getByRole("button", { name: "Notification volume" }));
  await expect.element(page.getByRole("dialog", { name: "Notification volume" })).toBeVisible();
  const slider = page.getByRole("slider", { name: "Notification volume" });
  await expect.element(slider).toHaveAttribute("aria-valuenow", "15");
  await expect.element(page.getByText("15%")).toBeVisible();

  slider.element().focus();
  await userEvent.keyboard("{ArrowUp}");
  await expect.element(page.getByText("20%")).toBeVisible();
  expect(getClientSettings().notificationSoundVolume).toBe(20);

  await userEvent.keyboard("{Home}");
  await expect.element(page.getByText("5%", { exact: true })).toBeVisible();
  expect(getClientSettings().notificationSoundVolume).toBe(5);
});

it("stores a drag once, on release, and leaves the slider where it was dropped", async () => {
  await using screen = await renderControls({ notificationSoundVolume: 50 });
  await userEvent.click(screen.getByRole("button", { name: "Notification volume" }));
  const slider = page.getByRole("slider", { name: "Notification volume" });
  await expect.element(slider).toHaveAttribute("aria-valuenow", "50");

  // The range input sits in the thumb, and the thumb in the track.
  const track = slider.element().parentElement!.parentElement!;
  const { left, top, bottom } = track.getBoundingClientRect();
  // Past both ends, so the levels do not depend on the popup's size or its opening transition.
  const pointer = (type: string, clientY: number) =>
    track.dispatchEvent(
      new PointerEvent(type, { bubbles: true, buttons: 1, clientX: left, clientY }),
    );

  pointer("pointerdown", top - 50);
  await expect.element(slider).toHaveAttribute("aria-valuenow", "100");
  pointer("pointermove", bottom + 50);
  await expect.element(slider).toHaveAttribute("aria-valuenow", "5");
  await expect.element(page.getByText("5%", { exact: true })).toBeVisible();
  // Nothing is stored while the slider moves: every stored step would queue its own write.
  expect(getClientSettings().notificationSoundVolume).toBe(50);

  pointer("pointerup", bottom + 50);
  await vi.waitFor(() => expect(getClientSettings().notificationSoundVolume).toBe(5));
  await expect.element(slider).toHaveAttribute("aria-valuenow", "5");
});

it("rests at the level last released while its write is on the way, then follows the store", async () => {
  await using screen = await renderControls({ notificationSoundVolume: 100 });
  const written = Promise.withResolvers<void>();
  persistence.held = written.promise;
  const button = screen.getByRole("button", { name: "Notification volume" });
  const dialog = page.getByRole("dialog", { name: "Notification volume" });
  const slider = page.getByRole("slider", { name: "Notification volume" });

  await userEvent.click(button);
  await expect.element(slider).toHaveAttribute("aria-valuenow", "100");
  slider.element().focus();
  // The first release's write is held, so the second waits and the store stays at the first.
  await userEvent.keyboard("{ArrowDown}");
  await userEvent.keyboard("{Home}");
  await expect.element(slider).toHaveAttribute("aria-valuenow", "5");
  expect(getClientSettings().notificationSoundVolume).toBe(95);

  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await userEvent.click(button);
  await expect.element(slider).toHaveAttribute("aria-valuenow", "5");
  await expect.element(page.getByText("5%", { exact: true })).toBeVisible();

  written.resolve();
  await vi.waitFor(() => expect(getClientSettings().notificationSoundVolume).toBe(5));
  // Stored, so a change from elsewhere (another window, Restore defaults) shows in the open popup.
  await updateClientSettings({ notificationSoundVolume: 80 });
  await expect.element(slider).toHaveAttribute("aria-valuenow", "80");
  await expect.element(page.getByText("80%")).toBeVisible();
});
