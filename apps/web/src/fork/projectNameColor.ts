import type { ProjectIconColor, ProjectIconOverride } from "@t3tools/contracts/project";
import { isProjectFaviconFallbackUrl } from "@t3tools/shared/projectFavicon";

import { deriveProjectIdentity } from "~/projectIdentity";

/**
 * A folder name takes its icon's colour, as `ProjectFavicon` draws it; null keeps it neutral.
 * Emoji and image icons have none. `faviconUrl` is the automatic icon's URL; if that image fails
 * to load, the icon falls back to a monogram but the name stays neutral.
 */
export function projectNameColor(
  project: {
    readonly title: string;
    readonly projectIcon?: ProjectIconOverride | null | undefined;
  },
  faviconUrl: string | null | undefined,
): ProjectIconColor | null {
  const icon = project.projectIcon;
  if (icon?.kind === "monogram" || icon?.kind === "lucide") return icon.color;
  if (icon?.kind === "emoji") return null;
  if (faviconUrl && !isProjectFaviconFallbackUrl(faviconUrl)) return null;
  return project.title.trim().length > 0 ? deriveProjectIdentity(project.title).color : null;
}
