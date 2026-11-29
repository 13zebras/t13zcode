import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Effect from "effect/Effect";

import type * as BackgroundPolicy from "../background/BackgroundPolicy.ts";

/**
 * Whether a tick of server start-up's automatic pull loop may pull, and so fetch (13Z-892).
 * Upstream asks only whether the host allows background work. With
 * `forkPolicy.automaticPullWithoutWindow` off, the tick also needs at least one client holding a
 * live activity lease, focused or not: any open window renews one every 25 seconds.
 */
export const mayRunAutomaticPull = (
  backgroundPolicy: BackgroundPolicy.BackgroundPolicy["Service"],
  allowWithoutWindow = forkPolicy.automaticPullWithoutWindow,
): Effect.Effect<boolean> =>
  allowWithoutWindow
    ? backgroundPolicy.shouldRunHostWork
    : Effect.all([backgroundPolicy.shouldRunHostWork, backgroundPolicy.snapshot]).pipe(
        Effect.map(([hostAllows, snapshot]) => hostAllows && snapshot.leases.length > 0),
      );
