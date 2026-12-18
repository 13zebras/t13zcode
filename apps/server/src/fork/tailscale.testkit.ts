import * as HostProcess from "@t3tools/shared/HostProcess";
import * as NetService from "@t3tools/shared/Net";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as RemoteOpenTargets from "../environment/RemoteOpenTargets.ts";
import * as ProcessRunner from "../processRunner.ts";

/**
 * Resolves the remote open targets the server adds to every server config read, on a host where
 * sshd listens and Tailscale answers as stopped, and returns every command it ran.
 */
export const commandsRunOnServerConfigRead = Effect.gen(function* () {
  const commands: Array<string> = [];
  const spawner = ChildProcessSpawner.make((command) => {
    if (ChildProcess.isStandardCommand(command)) {
      commands.push([command.command, ...command.args].join(" "));
    }
    return Effect.succeed(
      ChildProcessSpawner.makeHandle({
        pid: ChildProcessSpawner.ProcessId(1),
        exitCode: Effect.succeed(ChildProcessSpawner.ExitCode(1)),
        exitStatus: Effect.succeed({ _tag: "Exited", code: ChildProcessSpawner.ExitCode(1) }),
        isRunning: Effect.succeed(false),
        kill: () => Effect.void,
        unref: Effect.succeed(Effect.void),
        stdin: Sink.drain,
        stdout: Stream.empty,
        stderr: Stream.empty,
        all: Stream.empty,
        getInputFd: () => Sink.drain,
        getOutputFd: () => Stream.empty,
      }),
    );
  });
  const spawnerLayer = Layer.succeed(ChildProcessSpawner.ChildProcessSpawner, spawner);
  const net = Layer.succeed(NetService.NetService, {
    canListenOnHost: () => Effect.succeed(true),
    probeListenOnHost: () => Effect.succeed(true),
    isPortAvailableOnLoopback: () => Effect.succeed(true),
    hasListenerOnHost: () => Effect.succeed(true),
    reserveLoopbackPort: () => Effect.succeed(40_000),
    findAvailablePort: (preferred) => Effect.succeed(preferred),
  });
  const targets = yield* Effect.flatMap(RemoteOpenTargets.RemoteOpenTargets, (service) =>
    service.resolveTargets(),
  ).pipe(
    Effect.provideService(HostProcess.Hostname, "fork-test"),
    Effect.provideService(HostProcess.Username, "fork-user"),
    // Linux, so the mDNS name is the hostname and no `scutil` runs.
    Effect.provideService(HostProcess.Platform, "linux"),
    Effect.provide(
      RemoteOpenTargets.layer.pipe(
        Layer.provide(
          Layer.mergeAll(net, spawnerLayer, ProcessRunner.layer.pipe(Layer.provide(spawnerLayer))),
        ),
      ),
    ),
  );
  return { commands, targets };
});
