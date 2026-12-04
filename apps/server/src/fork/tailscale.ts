/**
 * tailscale - which of the server's own reads of the local Tailscale daemon run while the fork's
 * switches keep clients on this Mac. fork/FORK.md, "Cloud and remote features", lists every caller of
 * `@t3tools/tailscale` and the switch that keeps it from running.
 *
 * @module tailscale
 */
import { forkPolicy } from "@t3tools/shared/fork/policy";

/**
 * Whether the server looks for SSH routes (Tailscale MagicDNS and mDNS names) that a client on
 * another device opens files through. Clients on this Mac open files directly and never use them,
 * so without network access the server advertises none and runs neither `tailscale` nor the sshd
 * probes.
 */
export const forkFindsRemoteOpenTargets = forkPolicy.networkAccess;
