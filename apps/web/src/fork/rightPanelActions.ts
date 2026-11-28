import { Smartphone } from "lucide-react";

import { PullRequestGlyph } from "~/components/pullRequest/pullRequestIcons";

import { forkShowsPanelSurface, forkShowsRightPanelKind } from "./featureGates";

/** Whether the right panel's add lists offer an entry. The lists tell entries apart by icon. */
export const forkShowsSurfaceAction = (action: { readonly icon: unknown }) =>
  !(
    (action.icon === Smartphone && !forkShowsRightPanelKind("device")) ||
    (action.icon === PullRequestGlyph.pullRequest &&
      !forkShowsPanelSurface({ kind: "pull-request" })) ||
    (action.icon === PullRequestGlyph.link && !forkShowsPanelSurface({ kind: "pull-requests" }))
  );
