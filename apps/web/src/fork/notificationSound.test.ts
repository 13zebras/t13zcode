import type { ClientSettings } from "@t3tools/contracts/settings";
import { describe, expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({
  settings: { notificationMode: "sound", notificationSoundVolume: 100 },
  listeners: new Set<() => void>(),
  update: vi.fn(async (_patch: Record<string, unknown>) => undefined),
  play: vi.fn(async (_kind: string, _shouldPlay: () => boolean) => undefined),
  unlock: vi.fn(),
}));
vi.mock("../hooks/useSettings", () => ({
  getClientSettings: () => state.settings,
  subscribeClientSettings: (listener: () => void) => {
    state.listeners.add(listener);
    return () => state.listeners.delete(listener);
  },
  updateClientSettings: state.update,
}));
vi.mock(import("../threadNotifications"), async (original) => ({
  ...(await original()),
  playNotificationSound: state.play,
  unlockNotificationAudio: state.unlock,
}));

import {
  followNotificationSoundVolume,
  previewNotificationSound,
  setNotificationVolume,
  toggleNotificationMute,
  toggleNotificationSound,
} from "./notificationSound";
import { forkNotificationOutput } from "./notificationVolume";

type NotificationMode = ClientSettings["notificationMode"];

function setup(settings: { notificationMode: NotificationMode; notificationSoundVolume: number }) {
  vi.clearAllMocks();
  state.settings = settings;
  state.listeners.clear();
}

function fakeContext() {
  const gains: Array<{ gain: { value: number }; connect: ReturnType<typeof vi.fn> }> = [];
  const context = {
    destination: {},
    createGain: () => {
      const gain = { gain: { value: 1 }, connect: vi.fn() };
      gains.push(gain);
      return gain;
    },
  };
  return { context: context as unknown as AudioContext, destination: context.destination, gains };
}

describe("muting notification sounds", () => {
  it.each([
    ["sound", "off"],
    ["off", "sound"],
    ["notifications-and-sound", "notifications"],
    ["notifications", "notifications-and-sound"],
  ] as const)("turns %s into %s, and back", (mode, toggled) => {
    expect(toggleNotificationSound(mode)).toBe(toggled);
    expect(toggleNotificationSound(toggled)).toBe(mode);
  });

  it("stores the toggled mode, and readies audio only when sound comes back on", async () => {
    setup({ notificationMode: "notifications-and-sound", notificationSoundVolume: 100 });
    await toggleNotificationMute();
    expect(state.update).toHaveBeenLastCalledWith({ notificationMode: "notifications" });
    expect(state.unlock).not.toHaveBeenCalled();

    state.settings = { ...state.settings, notificationMode: "notifications" };
    await toggleNotificationMute();
    expect(state.update).toHaveBeenLastCalledWith({ notificationMode: "notifications-and-sound" });
    expect(state.unlock).toHaveBeenCalledTimes(1);
  });

  it("previews the sound even while muted", () => {
    setup({ notificationMode: "off", notificationSoundVolume: 30 });
    previewNotificationSound();
    expect(state.unlock).toHaveBeenCalledTimes(1);
    const [kind, shouldPlay] = state.play.mock.calls[0]!;
    expect(kind).toBe("completion");
    expect(shouldPlay()).toBe(true);
  });
});

describe("notification sound volume", () => {
  it("leaves the output as upstream has it at full volume", () => {
    setup({ notificationMode: "sound", notificationSoundVolume: 100 });
    followNotificationSoundVolume();
    const { context, destination, gains } = fakeContext();
    expect(forkNotificationOutput(context)).toBe(destination);
    expect(gains).toEqual([]);
  });

  it("follows the stored volume through one gain node, on a squared curve", () => {
    setup({ notificationMode: "sound", notificationSoundVolume: 50 });
    followNotificationSoundVolume();
    const { context, destination, gains } = fakeContext();
    const output = forkNotificationOutput(context);
    expect(output).toBe(gains[0]);
    expect(gains[0]!.connect).toHaveBeenCalledWith(destination);
    expect(gains[0]!.gain.value).toBeCloseTo(0.25);

    state.settings = { ...state.settings, notificationSoundVolume: 30 };
    for (const listener of state.listeners) listener();
    expect(forkNotificationOutput(context)).toBe(output);
    expect(gains).toHaveLength(1);
    expect(gains[0]!.gain.value).toBeCloseTo(0.09);
  });

  it("applies a new level before the settings store reports it, for the preview on release", () => {
    setup({ notificationMode: "sound", notificationSoundVolume: 100 });
    followNotificationSoundVolume();
    setNotificationVolume(20);
    expect(state.update).toHaveBeenLastCalledWith({ notificationSoundVolume: 20 });
    const { context, gains } = fakeContext();
    forkNotificationOutput(context);
    expect(gains[0]!.gain.value).toBeCloseTo(0.04);
  });
});
