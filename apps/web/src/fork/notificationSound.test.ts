import type { ClientSettings } from "@t3tools/contracts/settings";
import { describe, expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({
  settings: { notificationMode: "sound", notificationSoundVolume: 100 },
  listeners: new Set<() => void>(),
  update: vi.fn(async (_patch: Record<string, unknown>): Promise<void> => undefined),
  unlock: vi.fn(),
  audio: undefined as AudioContext | undefined,
  load: vi.fn(async (_context: AudioContext, _url: string) => ({ duration: 0.6 }) as AudioBuffer),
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
  unlockNotificationAudio: state.unlock,
  forkNotificationAudio: (() => ({ context: state.audio, load: state.load })) as never,
}));

import {
  commitNotificationVolume,
  followNotificationSoundVolume,
  toggleNotificationMute,
  toggleNotificationSound,
} from "./notificationSound";
import { forkNotificationOutput } from "./notificationVolume";

type NotificationMode = ClientSettings["notificationMode"];

function setup(settings: { notificationMode: NotificationMode; notificationSoundVolume: number }) {
  vi.clearAllMocks();
  state.settings = settings;
  state.listeners.clear();
  state.audio = undefined;
  // The real store holds a patch at once and writes it later; the write is what a test holds back.
  state.update.mockImplementation(async (patch) => {
    state.settings = { ...state.settings, ...patch };
    for (const listener of state.listeners) listener();
  });
}

function fakeContext(initial: "running" | "suspended" = "running") {
  const gains: Array<{ gain: { value: number }; connect: ReturnType<typeof vi.fn> }> = [];
  const sources: Array<{ gainAtStart: number | null; stop: ReturnType<typeof vi.fn> }> = [];
  const starts: Array<() => void> = [];
  const resumed = Promise.withResolvers<void>();
  const context = {
    state: initial as string,
    destination: {},
    resume: () => (context.state === "running" ? Promise.resolve() : resumed.promise),
    createGain: () => {
      const gain = { gain: { value: 1 }, connect: vi.fn() };
      gains.push(gain);
      return gain;
    },
    createBufferSource: () => {
      let output: unknown = null;
      const source = {
        buffer: null,
        gainAtStart: null as number | null,
        stop: vi.fn(),
        connect: (node: unknown) => {
          output = node;
        },
        start: () => {
          source.gainAtStart = output === context.destination ? 1 : gains[0]!.gain.value;
          sources.push(source);
          starts.shift()?.();
        },
      };
      return source;
    },
  };
  return {
    context: context as unknown as AudioContext,
    destination: context.destination,
    gains,
    sources,
    /** Resolves when the next sound starts. */
    nextStart: () => new Promise<void>((resolve) => starts.push(resolve)),
    resume: () => {
      context.state = "running";
      resumed.resolve();
    },
  };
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

  it("stores a burst of releases one write at a time, and never an older level over a newer", async () => {
    setup({ notificationMode: "sound", notificationSoundVolume: 100 });
    followNotificationSoundVolume();
    const { context, destination, gains } = fakeContext();
    const writes: Array<() => Promise<void>> = [];
    state.update.mockImplementation((patch) => {
      state.settings = { ...state.settings, ...patch };
      for (const listener of state.listeners) listener();
      const written = Promise.withResolvers<void>();
      writes.push(() => {
        written.resolve();
        return written.promise;
      });
      return written.promise;
    });

    for (const level of [95, 90, 85, 20]) commitNotificationVolume(level);
    expect(state.update.mock.calls).toEqual([[{ notificationSoundVolume: 95 }]]);
    // The store still holds 95, and a change to another setting must not bring that level back.
    for (const listener of state.listeners) listener();
    forkNotificationOutput(context);
    expect(gains[0]!.gain.value).toBeCloseTo(0.04);

    await writes.shift()!();
    expect(state.update.mock.calls).toEqual([
      [{ notificationSoundVolume: 95 }],
      [{ notificationSoundVolume: 20 }],
    ]);
    await writes.shift()!();
    expect(state.update).toHaveBeenCalledTimes(2);
    expect(state.settings.notificationSoundVolume).toBe(20);

    // Stored, so the level follows the store again, as on Restore defaults.
    state.settings = { ...state.settings, notificationSoundVolume: 100 };
    for (const listener of state.listeners) listener();
    expect(forkNotificationOutput(context)).toBe(destination);
  });
});

describe("the preview on release", () => {
  it("plays at the released level while muted, once a suspended context has resumed", async () => {
    setup({ notificationMode: "off", notificationSoundVolume: 100 });
    followNotificationSoundVolume();
    const audio = fakeContext("suspended");
    state.audio = audio.context;
    const started = audio.nextStart();

    commitNotificationVolume(30);
    expect(state.unlock).toHaveBeenCalledTimes(1);
    await state.load.mock.results[0]!.value;
    expect(audio.sources).toEqual([]);

    audio.resume();
    await started;
    expect(audio.sources).toHaveLength(1);
    expect(audio.sources[0]!.gainAtStart).toBeCloseTo(0.09);
  });

  it("replaces a preview that is still playing, so each release is heard at its own level", async () => {
    setup({ notificationMode: "sound", notificationSoundVolume: 100 });
    followNotificationSoundVolume();
    const audio = fakeContext();
    state.audio = audio.context;

    let started = audio.nextStart();
    commitNotificationVolume(70);
    await started;
    started = audio.nextStart();
    commitNotificationVolume(25);
    await started;

    expect(audio.sources).toHaveLength(2);
    expect(audio.sources[0]!.stop).toHaveBeenCalledTimes(1);
    expect(audio.sources[1]!.stop).not.toHaveBeenCalled();
    expect(audio.sources[0]!.gainAtStart).toBeCloseTo(0.49);
    expect(audio.sources[1]!.gainAtStart).toBeCloseTo(0.0625);
  });

  it("plays only the newest of releases that come before the sound is ready", async () => {
    setup({ notificationMode: "sound", notificationSoundVolume: 100 });
    followNotificationSoundVolume();
    const audio = fakeContext("suspended");
    state.audio = audio.context;
    const started = audio.nextStart();

    commitNotificationVolume(70);
    commitNotificationVolume(25);
    audio.resume();
    await started;
    await state.load.mock.results[1]!.value;

    expect(audio.sources).toHaveLength(1);
    expect(audio.sources[0]!.gainAtStart).toBeCloseTo(0.0625);
  });
});
