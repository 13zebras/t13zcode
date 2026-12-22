import { appAtomRegistry } from "../rpc/atomRegistry";
import { primaryServerSettingsAtom } from "../state/server";

function setColor(root: HTMLElement, name: string, value: string): void {
  // The server stores any text; only a real colour reaches the page.
  if (CSS.supports("color", value)) root.style.setProperty(name, value);
  else root.style.removeProperty(name);
}

/** Follows the t13z settings page's timestamp colours, set on <html> for fork.css to read. */
export function startForkTimestampColors(): void {
  if (typeof document === "undefined" || typeof CSS === "undefined") return;
  const root = document.documentElement;
  appAtomRegistry.subscribe(
    primaryServerSettingsAtom,
    (settings) => {
      setColor(root, "--fork-message-time", settings.t13zTimestampColor);
      setColor(root, "--fork-turn-start-time", settings.t13zStartedAtColor);
    },
    { immediate: true },
  );
}
