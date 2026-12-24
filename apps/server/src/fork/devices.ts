import {
  DeviceEasAccountError,
  DeviceHostUnavailableError,
  DeviceSimlockIdentityError,
  LOCAL_DEVICE_HOST_ID,
} from "@t3tools/contracts/device";
import { forkFeatureOffMessage } from "@t3tools/shared/fork/features";
import { forkPolicy } from "@t3tools/shared/fork/policy";
import * as Effect from "effect/Effect";

import type * as DeviceService from "../device/DeviceService.ts";

const DEVICES_OFF = forkFeatureOffMessage("device support");

/**
 * The device service as the browser's RPC methods see it. With `forkPolicy.devices` off, every
 * method that would reach a device, a host or Expo refuses; the state stream still reports
 * device support as off.
 */
export function withForkDeviceRefusals(
  service: DeviceService.DeviceService["Service"],
): DeviceService.DeviceService["Service"] {
  if (forkPolicy.devices) return service;
  const off = Effect.fail(
    new DeviceHostUnavailableError({
      hostId: LOCAL_DEVICE_HOST_ID,
      hostLabel: "Devices",
      reason: DEVICES_OFF,
    }),
  );
  const refuse = () => off;
  return {
    ...service,
    configure: refuse,
    testHost: refuse,
    easAccount: () => Effect.fail(new DeviceEasAccountError({ reason: DEVICES_OFF })),
    simlockIdentity: () => Effect.fail(new DeviceSimlockIdentityError({ reason: DEVICES_OFF })),
    list: off,
    updateTool: refuse,
    inspect: service.state,
    retryHost: refuse,
    open: refuse,
    close: refuse,
    shutdown: refuse,
    detail: refuse,
    action: refuse,
  };
}
