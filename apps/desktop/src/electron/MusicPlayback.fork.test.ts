import { forkPolicy } from "@t3tools/shared/fork/policy";
import { expect, it } from "vite-plus/test";

import { watchMusicPlayback } from "./MusicPlayback.ts";

it.skipIf(forkPolicy.voice)("does not listen for player notifications while voice is off", () => {
  for (const platform of ["darwin", "linux"] as const) {
    expect(watchMusicPlayback(platform, () => expect.unreachable())).toBeUndefined();
  }
});
