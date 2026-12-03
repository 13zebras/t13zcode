import "~/index.css";

import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { SidebarMenu, SidebarProvider } from "~/components/ui/sidebar";
import { __setClientSettingsForTests, getClientSettings } from "~/hooks/useSettings";
import { render } from "../../test/render";
import { ForkSoundControls } from "./SoundControls";

function renderControls(settings: Partial<typeof DEFAULT_CLIENT_SETTINGS>) {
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
