import { appAtomRegistry } from "../rpc/atomRegistry";
import { primaryServerSettingsAtom } from "../state/server";

/** Mix ratios used by fork.css and T13zSettings.tsx to derive question box colours from one accent. */
export const FORK_QUESTION_BG_MIX = "14%";
export const FORK_QUESTION_BORDER_MIX = "44%";

export function derivedQuestionBoxColors(accent: string) {
  return {
    accent,
    border: `color-mix(in oklab, ${accent} ${FORK_QUESTION_BORDER_MIX}, var(--background))`,
    background: `color-mix(in oklab, ${accent} ${FORK_QUESTION_BG_MIX}, var(--background))`,
  } as const;
}

function setColor(root: HTMLElement, name: string, value: string): void {
  // The server stores any text; only a real colour reaches the page.
  if (CSS.supports("color", value)) root.style.setProperty(name, value);
  else root.style.removeProperty(name);
}

/** Follows the t13z settings page's colours, set on <html> for fork.css to read. */
export function startForkTimestampColors(): void {
  if (typeof document === "undefined" || typeof CSS === "undefined") return;
  const root = document.documentElement;
  appAtomRegistry.subscribe(
    primaryServerSettingsAtom,
    (settings) => {
      setColor(root, "--fork-message-time", settings.t13zTimestampColor);
      setColor(root, "--fork-turn-start-time", settings.t13zStartedAtColor);
      setColor(root, "--fork-question-accent", settings.t13zQuestionBoxColor);
    },
    { immediate: true },
  );
}
