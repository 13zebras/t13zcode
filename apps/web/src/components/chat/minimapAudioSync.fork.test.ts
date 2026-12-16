import { forkPolicy } from "@t3tools/shared/fork/policy";
import { expect, it, vi } from "vite-plus/test";

import { setMinimapAudioActive } from "./minimapAudioSync";

it.skipIf(forkPolicy.voice)("never asks for system audio while voice is off", () => {
  const getUserMedia = vi.fn();
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  setMinimapAudioActive({} as HTMLElement, true);
  expect(getUserMedia).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
