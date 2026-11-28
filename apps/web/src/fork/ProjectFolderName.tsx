import { useAtomValue } from "@effect/atom-react";

import type { ProjectFaviconProject } from "~/components/ProjectFavicon";
import { cn } from "~/lib/utils";
import { projectIconColorClassName } from "~/projectIconColors";
import { projectFaviconUrlAtom } from "~/state/assets";
import { projectNameColor } from "./projectNameColor";

const NEUTRAL_NAME_CLASS_NAME = "text-sidebar-foreground/90";

/** A project folder's name, in its icon's colour (see `projectNameColor`). */
export function ProjectFolderName(props: { project: ProjectFaviconProject; name: string }) {
  if (props.project.projectIcon) {
    return <Name name={props.name} color={projectNameColor(props.project, null)} />;
  }
  return <AutomaticProjectFolderName {...props} />;
}

// Reads the same cached atom as the folder's `ProjectFavicon`, so it fetches nothing new.
function AutomaticProjectFolderName(props: { project: ProjectFaviconProject; name: string }) {
  const { project } = props;
  const faviconUrl = useAtomValue(
    projectFaviconUrlAtom({
      environmentId: project.environmentId,
      cwd: project.workspaceRoot,
      faviconPath: project.faviconPath,
    }),
  );
  return <Name name={props.name} color={projectNameColor(project, faviconUrl)} />;
}

function Name(props: { name: string; color: ReturnType<typeof projectNameColor> }) {
  return (
    <span
      data-testid="sidebar-project-folder-name"
      data-name-color={props.color ?? "neutral"}
      className={cn(
        "min-w-0 flex-1 truncate text-sm font-medium",
        props.color === null ? NEUTRAL_NAME_CLASS_NAME : projectIconColorClassName(props.color),
      )}
    >
      {props.name}
    </span>
  );
}
