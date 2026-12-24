import type { ToolActivityIcon } from "@t3tools/contracts/providerRuntime";
import { forkPolicy } from "@t3tools/shared/fork/policy";

/**
 * With `externalIcons` off, a tool row drops a provider logo it would have to fetch and shows its
 * bundled tool icon. An inline `data:` logo needs no request, so it stays.
 */
export function hidesExternalToolLogo(icon: ToolActivityIcon): boolean {
  if (forkPolicy.externalIcons || icon._tag !== "themed-logo") return false;
  return [icon.logoUrl, icon.logoUrlDark].some((url) => url && !/^data:/i.test(url));
}

/** The ACP registry icon to load, or null so the bundled ACP icon shows instead of a CDN fetch. */
export function allowedAcpRegistryIconUrl(iconUrl: string | null): string | null {
  return forkPolicy.externalIcons ? iconUrl : null;
}
