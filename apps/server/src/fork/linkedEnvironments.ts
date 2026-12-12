import { forkIdentity } from "@t3tools/shared/fork/identity";
import { forkPolicy } from "@t3tools/shared/fork/policy";

/** Why the fork refuses linked environments (`forkPolicy.remoteEnvironments`), or undefined when it does not. */
export const forkLinksDenial = (): string | undefined =>
  forkPolicy.remoteEnvironments
    ? undefined
    : `Linked environments are off in ${forkIdentity.appName}.`;
