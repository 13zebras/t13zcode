import { Slider } from "@base-ui/react/slider";
import {
  MAX_NOTIFICATION_SOUND_VOLUME,
  MIN_NOTIFICATION_SOUND_VOLUME,
  NOTIFICATION_SOUND_VOLUME_STEP,
} from "@t3tools/contracts/settings";
import { useGT } from "gt-react";
import { SlidersVerticalIcon, Volume2Icon, VolumeXIcon } from "lucide-react";
import { useState } from "react";

import { ITEM_ICON_CLASS, type CommandPaletteActionItem } from "../components/CommandPalette.logic";
import { Popover, PopoverPopup, PopoverTrigger } from "../components/ui/popover";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "../components/ui/sidebar";
import { useClientSettings } from "../hooks/useSettings";
import { cn } from "../lib/utils";
import { hasNotificationSound, unlockNotificationAudio } from "../threadNotifications";
import {
  commitNotificationVolume,
  toggleNotificationMute,
  useNotificationVolume,
} from "./notificationSound";

/**
 * The sidebar footer's two sound buttons (13Z-912): a speaker that mutes and unmutes notification
 * sounds, and a popup with a vertical volume slider. Their colours are `--fork-sound-*` in
 * fork.css, hung on `data-fork-sound` and `data-fork-sound-fill`.
 */
export function ForkSoundControls() {
  const gt = useGT();
  const soundOn = useClientSettings((settings) => hasNotificationSound(settings.notificationMode));
  const restingVolume = useNotificationVolume();
  const [volumeOpen, setVolumeOpen] = useState(false);
  // Where a drag in progress has the slider. Nothing is stored until it is released.
  const [draftVolume, setDraftVolume] = useState<number | null>(null);
  const volume = draftVolume ?? restingVolume;
  const sound = soundOn ? "on" : "muted";
  const volumeLabel = gt`Notification volume`;

  return (
    <>
      {/* Shrinks only when the footer row runs out of room, matching SidebarUtilityItem. */}
      <SidebarMenuItem className="min-w-0 *:max-w-full">
        <SharedTooltipTrigger
          render={
            <SidebarMenuButton
              aria-label={gt`Mute notification sounds`}
              aria-pressed={!soundOn}
              data-fork-sound={sound}
              onClick={() => void toggleNotificationMute()}
              size="icon"
            />
          }
          label={soundOn ? gt`Mute notification sounds` : gt`Unmute notification sounds`}
        >
          {soundOn ? <Volume2Icon /> : <VolumeXIcon />}
        </SharedTooltipTrigger>
      </SidebarMenuItem>
      <SidebarMenuItem className="min-w-0 *:max-w-full">
        <Popover
          onOpenChange={(open) => {
            setVolumeOpen(open);
            // Opening is a gesture, so the sounds are loaded by the time the slider is released.
            if (open) unlockNotificationAudio();
            else setDraftVolume(null);
          }}
          open={volumeOpen}
        >
          <SharedTooltipTrigger
            // Both open above the button, and the tooltip would cover the open popup.
            disabled={volumeOpen}
            render={
              <PopoverTrigger aria-label={volumeLabel} render={<SidebarMenuButton size="icon" />} />
            }
            label={volumeLabel}
          >
            <SlidersVerticalIcon />
          </SharedTooltipTrigger>
          <PopoverPopup align="center" aria-label={volumeLabel} padding="compact" side="top">
            <div className="flex flex-col items-center gap-2">
              <Slider.Root
                max={MAX_NOTIFICATION_SOUND_VOLUME}
                min={MIN_NOTIFICATION_SOUND_VOLUME}
                onValueChange={(next) => setDraftVolume(next)}
                onValueCommitted={(next) => {
                  commitNotificationVolume(next);
                  setDraftVolume(null);
                }}
                orientation="vertical"
                step={NOTIFICATION_SOUND_VOLUME_STEP}
                // Keeps the thumb inside the control at both ends, clear of the popup's edge and
                // of the readout below.
                thumbAlignment="edge"
                value={volume}
              >
                <Slider.Control className="flex h-32 w-6 cursor-pointer touch-none justify-center select-none">
                  <Slider.Track className="h-full w-1.5 rounded-full bg-muted-foreground/25">
                    <Slider.Indicator
                      className={cn(
                        "rounded-full",
                        soundOn ? "bg-primary" : "bg-muted-foreground/60",
                      )}
                      data-fork-sound-fill={sound}
                    />
                    <Slider.Thumb
                      aria-label={volumeLabel}
                      className="size-4 rounded-full border-2 border-primary bg-background shadow-sm outline-hidden has-focus-visible:ring-2 has-focus-visible:ring-ring has-focus-visible:ring-inset"
                    />
                  </Slider.Track>
                </Slider.Control>
              </Slider.Root>
              {/* The slider announces its own value; a live output would say it twice. */}
              <output
                aria-live="off"
                // As wide as "100%", or the centred popup would shift when the level reaches it.
                className="w-[4ch] text-center font-mono text-xs font-medium tabular-nums text-muted-foreground"
              >
                {volume}%
              </output>
            </div>
          </PopoverPopup>
        </Popover>
      </SidebarMenuItem>
    </>
  );
}

/** The command palette's mute and unmute action, the same toggle as the sidebar button. */
export function useForkSoundPaletteItem(): CommandPaletteActionItem {
  const gt = useGT();
  const soundOn = useClientSettings((settings) => hasNotificationSound(settings.notificationMode));
  const Icon = soundOn ? VolumeXIcon : Volume2Icon;
  return {
    kind: "action",
    value: "action:notification-sound",
    searchTerms: ["mute", "unmute", "sound", "notification", "alert", "volume", "silence"],
    title: soundOn ? gt`Mute notification sounds` : gt`Unmute notification sounds`,
    icon: <Icon className={ITEM_ICON_CLASS} />,
    run: toggleNotificationMute,
  };
}
