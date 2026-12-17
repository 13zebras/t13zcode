import { useAtomValue } from "@effect/atom-react";
import { isProjectFaviconFallbackUrl } from "@t3tools/shared/projectFavicon";
import { useState } from "react";

import type { ProjectFaviconProject } from "~/components/ProjectFavicon";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { projectIconColorClassName } from "~/projectIconColors";
import { projectFaviconUrlAtom } from "~/state/assets";
import { textDirection } from "~/textDirection";
import { projectNameColor } from "./projectNameColor";

const NEUTRAL_NAME_CLASS_NAME = "text-sidebar-foreground/90";

type ProjectFolderNameProps = {
  project: ProjectFaviconProject;
  name: string;
  /** The same fallbacks the folder's `ProjectFavicon` gets, walked the same way. */
  fallbackProjects?: ReadonlyArray<ProjectFaviconProject>;
  monogramTitle?: string;
};

/** A project folder's name, in its icon's colour (see `projectNameColor`). */
export function ProjectFolderName(props: ProjectFolderNameProps) {
  if (props.project.projectIcon) {
    return <Name name={props.name} color={projectNameColor(props.project, null)} />;
  }
  return <AutomaticProjectFolderName {...props} />;
}

// Reads the same cached atom as the folder's `ProjectFavicon`, so it fetches nothing new.
function AutomaticProjectFolderName(props: ProjectFolderNameProps) {
  const { project } = props;
  const faviconUrl = useAtomValue(
    projectFaviconUrlAtom({
      environmentId: project.environmentId,
      cwd: project.workspaceRoot,
      faviconPath: project.faviconPath,
    }),
  );
  const monogramTitle = props.monogramTitle ?? project.title;
  const [nextProject, ...laterProjects] = props.fallbackProjects ?? [];
  if (nextProject && (!faviconUrl || isProjectFaviconFallbackUrl(faviconUrl))) {
    return (
      <ProjectFolderName
        project={nextProject}
        name={props.name}
        fallbackProjects={laterProjects}
        monogramTitle={monogramTitle}
      />
    );
  }
  return (
    <Name
      name={props.name}
      color={projectNameColor({ ...project, title: monogramTitle }, faviconUrl)}
    />
  );
}

function Name(props: { name: string; color: ReturnType<typeof projectNameColor> }) {
  // Upstream's tooltip for a name the row cuts off.
  const [cutOffName, setCutOffName] = useState<string | null>(null);
  return (
    <SharedTooltipTrigger
      render={
        <span
          ref={(name) => {
            if (name === null) return;
            return observeResize(name, () =>
              setCutOffName(name.scrollWidth > name.clientWidth ? props.name : null),
            );
          }}
          data-testid="sidebar-project-folder-name"
          data-name-color={props.color ?? "neutral"}
          dir={textDirection(props.name)}
          className={cn(
            "min-w-0 flex-1 truncate text-sm font-medium",
            props.color === null ? NEUTRAL_NAME_CLASS_NAME : projectIconColorClassName(props.color),
          )}
        />
      }
      label={props.name}
      align="start"
      disabled={cutOffName !== props.name}
    >
      {props.name}
    </SharedTooltipTrigger>
  );
}
